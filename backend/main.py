
from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from pathlib import Path
from typing import Optional
from contextlib import contextmanager
from datetime import datetime
import sqlite3
import math
import hashlib
import secrets
import numpy as np
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor

# ============================================================
# CONFIGURATION
# ============================================================

ROOT = Path(__file__).resolve().parent
DB_PATH = ROOT / "ambulance.db"
UPLOAD_DIR = ROOT / "emergency_uploads"
UPLOAD_DIR.mkdir(exist_ok=True)

app = FastAPI(title="AI Smart Ambulance Management API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:5174",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount(
    "/emergency-images",
    StaticFiles(directory=str(UPLOAD_DIR)),
    name="emergency-images"
)

# ============================================================
# DATABASE HELPERS
# ============================================================

def db():
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 15000")
    return conn


@contextmanager
def transaction():
    conn = db()
    try:
        conn.execute("BEGIN IMMEDIATE")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def rows(query, params=()):
    with db() as conn:
        return [dict(r) for r in conn.execute(query, params).fetchall()]


def row(query, params=()):
    result = rows(query, params)
    return result[0] if result else None


def add_column(conn, table, column, definition):
    existing = {
        item["name"]
        for item in conn.execute(f"PRAGMA table_info({table})")
    }
    if column not in existing:
        conn.execute(
            f"ALTER TABLE {table} ADD COLUMN {column} {definition}"
        )


# ============================================================
# INITIAL DATA
# ============================================================

HOSPITALS = [
    ("H-01", "SS Institute of Medical Sciences and Research Centre",
     "NH-4, Davanagere", 14.4649, 75.9232, "Multi-speciality", 100),
    ("H-02", "Bapuji Hospital",
     "Davanagere", 14.4636, 75.9220, "General Hospital", 80),
    ("H-03", "Chigateri District Hospital",
     "Davanagere", 14.4662, 75.9200, "District Hospital", 120),
    ("H-04", "S S Narayana Heart Centre",
     "Davanagere", 14.4650, 75.9270, "Cardiac Care", 50),
    ("H-05", "City Central Hospital (Demo)",
     "Davanagere", 14.4630, 75.9180, "Demo Hospital", 40),
]

AMBULANCES = [
    ("AMB-01", "City Centre", "Available", 14.4644, 75.9218),
    ("AMB-02", "Railway Station", "Available", 14.4660, 75.9240),
    ("AMB-03", "Hospital Area", "Available", 14.4690, 75.9190),
    ("AMB-04", "Bus Stand", "Available", 14.4630, 75.9100),
    ("AMB-05", "Industrial Area", "Available", 14.4700, 75.9300),
("AMB-06", "University Road", "Available", 14.4750, 75.9200),
("AMB-07", "Market Area", "Available", 14.4600, 75.9150),
("AMB-08", "New Bus Terminal", "Available", 14.4680, 75.9250),
]


# ============================================================
# PASSWORD HELPERS
# ============================================================

def hash_password(password, salt=None):
    salt = salt or secrets.token_hex(16)
    hashed = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode(),
        salt.encode(),
        200000
    ).hex()
    return f"{salt}${hashed}"


def verify_password(password, stored):
    try:
        salt, original_hash = stored.split("$")
        candidate = hash_password(password, salt).split("$")[1]
        return secrets.compare_digest(candidate, original_hash)
    except (ValueError, AttributeError):
        return False


# ============================================================
# DATABASE INITIALIZATION AND MIGRATION
# ============================================================

def init_db():
    with db() as conn:
        conn.executescript("""
        CREATE TABLE IF NOT EXISTS hospitals (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            address TEXT,
            latitude REAL,
            longitude REAL,
            specialization TEXT,
            total_beds INTEGER DEFAULT 50,
            available_beds INTEGER DEFAULT 50,
            occupied_beds INTEGER DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS ambulances (
            id TEXT PRIMARY KEY,
            location TEXT,
            status TEXT DEFAULT 'Available',
            latitude REAL,
            longitude REAL
        );

        CREATE TABLE IF NOT EXISTS emergencies (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            reporter_name TEXT,
            contact TEXT,
            emergency_type TEXT,
            reported_by TEXT,
            patient_condition TEXT,
            location TEXT,
            description TEXT,
            latitude REAL,
            longitude REAL,
            status TEXT DEFAULT 'Pending',
            ambulance_id TEXT,
            hospital_id TEXT,
            hospital_status TEXT DEFAULT 'Not Notified',
            driver_status TEXT DEFAULT 'Awaiting Assignment',
            created_at TEXT,
            bed_reserved INTEGER DEFAULT 0,
            bed_occupied INTEGER DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS emergency_images (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            emergency_id INTEGER,
            image_url TEXT,
            FOREIGN KEY(emergency_id) REFERENCES emergencies(id)
        );

        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL,
            linked_id TEXT
        );
        """)

        add_column(conn, "hospitals", "total_beds", "INTEGER DEFAULT 50")
        add_column(conn, "hospitals", "available_beds", "INTEGER DEFAULT 50")
        add_column(conn, "hospitals", "occupied_beds", "INTEGER DEFAULT 0")
        add_column(conn, "emergencies", "bed_reserved", "INTEGER DEFAULT 0")
        add_column(conn, "emergencies", "bed_occupied", "INTEGER DEFAULT 0")

        for item in HOSPITALS:
            conn.execute("""
                INSERT OR IGNORE INTO hospitals
                (id,name,address,latitude,longitude,specialization,
                 total_beds,available_beds,occupied_beds)
                VALUES (?,?,?,?,?,?,?,?,0)
            """, (*item, item[6]))

        for item in AMBULANCES:
            conn.execute("""
                INSERT OR IGNORE INTO ambulances
                (id,location,status,latitude,longitude)
                VALUES (?,?,?,?,?)
            """, item)

        demo_users = [
            ("admin", "admin123", "admin", None),
            ("driver", "driver123", "driver", "AMB-01"),
            ("hospital", "hospital123", "hospital", "H-01"),
        ]

        for username, password, role, linked_id in demo_users:
            exists = conn.execute(
                "SELECT id FROM users WHERE username=?",
                (username,)
            ).fetchone()

            if not exists:
                conn.execute("""
                    INSERT INTO users
                    (username,password_hash,role,linked_id)
                    VALUES (?,?,?,?)
                """, (
                    username,
                    hash_password(password),
                    role,
                    linked_id
                ))

        conn.commit()


init_db()


# ============================================================
# REQUEST MODELS
# ============================================================

class EmergencyInput(BaseModel):
    reporter_name: str
    contact: str
    emergency_type: str
    reported_by: str
    patient_condition: str
    location: str
    description: str
    latitude: Optional[float] = None
    longitude: Optional[float] = None


class AssignmentInput(BaseModel):
    ambulance_id: str
    hospital_id: str


class StatusInput(BaseModel):
    status: str


class LoginInput(BaseModel):
    username: str
    password: str


class BedCapacityInput(BaseModel):
    total_beds: int = Field(ge=0)
    available_beds: int = Field(ge=0)


class AmbulanceLocationInput(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    location: Optional[str] = None


class RoutePredictionInput(BaseModel):
    distance_km: float = Field(gt=0, le=1000)
    junctions: int = Field(ge=0, le=100)
    traffic_level: str = "Moderate"
    hour: int = Field(default=12, ge=0, le=23)


# ============================================================
# DISTANCE CALCULATION
# ============================================================

def distance(lat1, lon1, lat2, lon2):
    if None in (lat1, lon1, lat2, lon2):
        return None

    radius = 6371
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)

    a = (
        math.sin(dp / 2) ** 2
        + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    )

    return radius * 2 * math.atan2(
        math.sqrt(a),
        math.sqrt(max(0, 1 - a))
    )


def get_coordinates(emergency):
    if (
        emergency.get("latitude") is not None
        and emergency.get("longitude") is not None
    ):
        return emergency["latitude"], emergency["longitude"]

    try:
        parts = emergency["location"].split(",")
        return float(parts[0]), float(parts[1])
    except (ValueError, AttributeError, IndexError):
        return None, None


# ============================================================
# RANDOM FOREST ML MODEL
# DEMONSTRATION MODEL TRAINED ON SYNTHETIC DATA
# ============================================================

TRAINING_DATA = [
    (2.0, 1, 0, 8, 6),
    (3.0, 2, 0, 10, 8),
    (4.0, 2, 1, 9, 13),
    (5.0, 3, 1, 17, 19),
    (6.0, 4, 2, 18, 30),
    (7.0, 5, 2, 19, 38),
    (2.5, 1, 0, 14, 7),
    (4.5, 3, 1, 13, 16),
    (5.5, 4, 2, 8, 27),
    (3.5, 2, 0, 22, 10),
    (8.0, 5, 2, 17, 42),
    (6.0, 2, 1, 12, 18),
    (2.0, 2, 1, 18, 12),
    (7.5, 4, 1, 11, 23),
    (4.0, 1, 0, 6, 9),
    (5.0, 3, 2, 18, 26),
    (3.0, 1, 0, 16, 8),
    (9.0, 6, 2, 19, 48),
    (4.0, 4, 1, 8, 17),
    (6.5, 3, 1, 15, 21),
    (2.5, 1, 0, 11, 7),
    (8.0, 4, 2, 20, 41),
    (5.0, 2, 1, 14, 15),
    (3.5, 3, 2, 9, 19),
    (7.0, 5, 1, 13, 25),
    (4.5, 2, 0, 23, 12),
    (6.0, 4, 2, 7, 29),
    (2.0, 1, 1, 18, 9),
    (9.0, 6, 1, 14, 30),
    (5.5, 3, 0, 2, 13),
]

X_TRAIN = np.array([
    [d, j, t, h]
    for d, j, t, h, eta in TRAINING_DATA
])

Y_ETA = np.array([
    eta for d, j, t, h, eta in TRAINING_DATA
])

Y_TRAFFIC = np.array([
    t for d, j, t, h, eta in TRAINING_DATA
])

eta_model = RandomForestRegressor(
    n_estimators=100,
    random_state=42
)

traffic_model = RandomForestClassifier(
    n_estimators=100,
    random_state=42
)

eta_model.fit(X_TRAIN, Y_ETA)
traffic_model.fit(X_TRAIN, Y_TRAFFIC)


@app.post("/predict-route")
def predict_route(data: RoutePredictionInput):
    traffic_values = {
        "Low": 0,
        "Moderate": 1,
        "Heavy": 2
    }

    if data.traffic_level not in traffic_values:
        raise HTTPException(
            400,
            "Traffic level must be Low, Moderate or Heavy"
        )

    features = np.array([[
        data.distance_km,
        data.junctions,
        traffic_values[data.traffic_level],
        data.hour
    ]])

    predicted_eta = float(eta_model.predict(features)[0])
    predicted_traffic = int(traffic_model.predict(features)[0])

    traffic_names = {
        0: "Low",
        1: "Moderate",
        2: "Heavy"
    }

    return {
        "model": "Random Forest",
        "prediction_type": "Prototype demonstration using synthetic training data",
        "predicted_eta_minutes": round(max(1, predicted_eta), 1),
        "predicted_traffic": traffic_names[predicted_traffic]
    }


# ============================================================
# HOME
# ============================================================

@app.get("/")
def home():
    return {
        "message": "Smart Ambulance API is running",
        "database": str(DB_PATH)
    }


# ============================================================
# LOGIN
# DEMO LOGIN API; NOT A COMPLETE AUTHENTICATION SYSTEM
# ============================================================

@app.post("/login")
def login(data: LoginInput):
    user = row(
        "SELECT * FROM users WHERE username=?",
        (data.username,)
    )

    if not user or not verify_password(
        data.password,
        user["password_hash"]
    ):
        raise HTTPException(401, "Invalid username or password")

    return {
        "message": "Login successful",
        "username": user["username"],
        "role": user["role"],
        "linked_id": user["linked_id"]
    }


# ============================================================
# EMERGENCY REPORTING
# ============================================================

@app.post("/emergency")
def create_emergency(data: EmergencyInput):
    if not data.reporter_name.strip():
        raise HTTPException(400, "Reporter name is required")

    if not data.contact.strip():
        raise HTTPException(400, "Contact number is required")

    if not data.location.strip():
        raise HTTPException(400, "Emergency location is required")

    with transaction() as conn:
        cur = conn.execute("""
            INSERT INTO emergencies
            (reporter_name,contact,emergency_type,reported_by,
             patient_condition,location,description,latitude,longitude,
             status,created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)
        """, (
            data.reporter_name.strip(),
            data.contact.strip(),
            data.emergency_type,
            data.reported_by,
            data.patient_condition,
            data.location.strip(),
            data.description,
            data.latitude,
            data.longitude,
            "Pending",
            datetime.now().isoformat()
        ))

        emergency_id = cur.lastrowid

    return {
        "message": "Emergency reported successfully",
        "id": emergency_id
    }


# ============================================================
# EMERGENCY IMAGE UPLOAD
# ============================================================

@app.post("/emergencies/{emergency_id}/images")
async def upload_images(
    emergency_id: int,
    files: list[UploadFile] = File(...)
):
    if not row(
        "SELECT id FROM emergencies WHERE id=?",
        (emergency_id,)
    ):
        raise HTTPException(404, "Emergency not found")

    if not 1 <= len(files) <= 4:
        raise HTTPException(400, "Upload between 1 and 4 images")

    saved_paths = []
    saved_urls = []

    allowed_types = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp"
    }

    try:
        for index, file in enumerate(files):
            ext = Path(file.filename or "").suffix.lower()

            if ext not in allowed_types:
                raise HTTPException(
                    400,
                    "Only JPG, PNG and WebP images are allowed"
                )

            content = await file.read()

            if not content or len(content) > 5 * 1024 * 1024:
                raise HTTPException(
                    400,
                    "Each image must be non-empty and below 5 MB"
                )

            valid_signature = (
                (ext in [".jpg", ".jpeg"] and content.startswith(b"\xff\xd8\xff"))
                or (ext == ".png" and content.startswith(b"\x89PNG\r\n\x1a\n"))
                or (ext == ".webp" and content.startswith(b"RIFF")
                    and content[8:12] == b"WEBP")
            )

            if not valid_signature:
                raise HTTPException(
                    400,
                    "Image content does not match its file extension"
                )

            filename = (
                f"emergency_{emergency_id}_"
                f"{secrets.token_hex(8)}_{index}{ext}"
            )

            path = UPLOAD_DIR / filename
            path.write_bytes(content)
            saved_paths.append(path)

            url = f"/emergency-images/{filename}"
            saved_urls.append(url)

        with transaction() as conn:
            for url in saved_urls:
                conn.execute("""
                    INSERT INTO emergency_images (emergency_id,image_url)
                    VALUES (?,?)
                """, (emergency_id, url))

    except Exception:
        for path in saved_paths:
            if path.exists():
                path.unlink()
        raise

    return {
        "message": "Images uploaded successfully",
        "images": saved_urls
    }


# ============================================================
# GET EMERGENCIES
# ============================================================

@app.get("/emergencies")
def get_emergencies():
    return rows("""
        SELECT * FROM emergencies
        ORDER BY id DESC
    """)


@app.get("/emergencies/{emergency_id}")
def get_emergency(emergency_id: int):
    emergency = row(
        "SELECT * FROM emergencies WHERE id=?",
        (emergency_id,)
    )

    if not emergency:
        raise HTTPException(404, "Emergency not found")

    emergency["images"] = [
        item["image_url"]
        for item in rows(
            "SELECT image_url FROM emergency_images WHERE emergency_id=?",
            (emergency_id,)
        )
    ]

    return emergency


# ============================================================
# AMBULANCE MANAGEMENT
# ============================================================

@app.get("/ambulances")
def get_ambulances():
    return rows("""
        SELECT * FROM ambulances
        ORDER BY id
    """)


@app.patch("/ambulances/{ambulance_id}/location")
def update_ambulance_location(
    ambulance_id: str,
    data: AmbulanceLocationInput
):
    with transaction() as conn:
        ambulance = conn.execute(
            "SELECT * FROM ambulances WHERE id=?",
            (ambulance_id,)
        ).fetchone()

        if not ambulance:
            raise HTTPException(404, "Ambulance not found")

        conn.execute("""
            UPDATE ambulances
            SET latitude=?,longitude=?,location=COALESCE(?,location)
            WHERE id=?
        """, (
            data.latitude,
            data.longitude,
            data.location,
            ambulance_id
        ))

    return {"message": "Ambulance location updated"}


# ============================================================
# HOSPITAL MANAGEMENT AND BED CAPACITY
# ============================================================

@app.get("/hospitals")
def get_hospitals():
    return rows("""
        SELECT
            h.*,
            (
                SELECT COUNT(*)
                FROM emergencies e
                WHERE e.hospital_id=h.id
                  AND e.bed_reserved=1
                  AND e.bed_occupied=0
            ) AS reserved_beds
        FROM hospitals h
        ORDER BY h.id
    """)


@app.patch("/hospitals/{hospital_id}/capacity")
def update_hospital_capacity(
    hospital_id: str,
    data: BedCapacityInput
):
    with transaction() as conn:
        hospital = conn.execute(
            "SELECT * FROM hospitals WHERE id=?",
            (hospital_id,)
        ).fetchone()

        if not hospital:
            raise HTTPException(404, "Hospital not found")

        reserved = conn.execute("""
            SELECT COUNT(*) AS count
            FROM emergencies
            WHERE hospital_id=?
              AND bed_reserved=1
              AND bed_occupied=0
        """, (hospital_id,)).fetchone()["count"]

        occupied = hospital["occupied_beds"] or 0

        if data.total_beds < occupied + reserved + data.available_beds:
            raise HTTPException(
                400,
                "Total beds cannot be lower than occupied, reserved and available beds"
            )

        conn.execute("""
            UPDATE hospitals
            SET total_beds=?,available_beds=?
            WHERE id=?
        """, (
            data.total_beds,
            data.available_beds,
            hospital_id
        ))

    return {"message": "Hospital bed capacity updated"}


# ============================================================
# RECOMMENDATIONS
# ============================================================

@app.get("/emergencies/{emergency_id}/recommendation")
def recommendation(emergency_id: int):
    emergency = row(
        "SELECT * FROM emergencies WHERE id=?",
        (emergency_id,)
    )

    if not emergency:
        raise HTTPException(404, "Emergency not found")

    lat, lon = get_coordinates(emergency)

    ambulances = rows("""
        SELECT * FROM ambulances
        WHERE status='Available'
    """)

    hospitals = rows("""
        SELECT * FROM hospitals
        WHERE available_beds > 0
    """)

    coordinates_available = lat is not None and lon is not None

    for ambulance in ambulances:
        ambulance["distance_km"] = (
            round(distance(
                lat, lon,
                ambulance["latitude"],
                ambulance["longitude"]
            ), 2)
            if coordinates_available else None
        )

    for hospital in hospitals:
        hospital["distance_km"] = (
            round(distance(
                lat, lon,
                hospital["latitude"],
                hospital["longitude"]
            ), 2)
            if coordinates_available else None
        )

    if coordinates_available:
        ambulances.sort(
            key=lambda item: (
                item["distance_km"] is None,
                item["distance_km"] or float("inf")
            )
        )
        hospitals.sort(
            key=lambda item: (
                item["distance_km"] is None,
                item["distance_km"] or float("inf")
            )
        )

    return {
        "ambulances": ambulances,
        "hospitals": hospitals,
        "recommended_ambulance": ambulances[0] if ambulances else None,
        "recommended_hospital": hospitals[0] if hospitals else None,
        "location_coordinates_available": coordinates_available
    }


# ============================================================
# MANUAL AMBULANCE AND HOSPITAL ASSIGNMENT
# NO AUTOMATIC ALLOCATION
# ============================================================

@app.post("/emergencies/{emergency_id}/assign")
def assign_emergency(
    emergency_id: int,
    data: AssignmentInput
):
    with transaction() as conn:
        emergency = conn.execute(
            "SELECT * FROM emergencies WHERE id=?",
            (emergency_id,)
        ).fetchone()

        ambulance = conn.execute(
            "SELECT * FROM ambulances WHERE id=?",
            (data.ambulance_id,)
        ).fetchone()

        hospital = conn.execute(
            "SELECT * FROM hospitals WHERE id=?",
            (data.hospital_id,)
        ).fetchone()

        if not emergency:
            raise HTTPException(404, "Emergency not found")

        if emergency["status"] == "Completed":
            raise HTTPException(400, "Completed emergency cannot be reassigned")

        if emergency["ambulance_id"]:
            raise HTTPException(
                400,
                "An ambulance is already assigned to this emergency"
            )

        if not ambulance or ambulance["status"] != "Available":
            raise HTTPException(400, "Ambulance is not available")

        if not hospital:
            raise HTTPException(404, "Hospital not found")

        if hospital["available_beds"] <= 0:
            raise HTTPException(400, "Selected hospital has no available beds")

        conn.execute("""
            UPDATE ambulances SET status='Assigned'
            WHERE id=?
        """, (data.ambulance_id,))

        conn.execute("""
            UPDATE hospitals
            SET available_beds=available_beds-1
            WHERE id=? AND available_beds>0
        """, (data.hospital_id,))

        conn.execute("""
            UPDATE emergencies
            SET ambulance_id=?,
                hospital_id=?,
                status='Ambulance Assigned',
                hospital_status='Alert Received',
                driver_status='Awaiting Assignment',
                bed_reserved=1,
                bed_occupied=0
            WHERE id=?
        """, (
            data.ambulance_id,
            data.hospital_id,
            emergency_id
        ))

    return {
        "message": "Manual ambulance and hospital assignment confirmed",
        "ambulance_id": data.ambulance_id,
        "hospital_id": data.hospital_id
    }


# ============================================================
# DRIVER JOURNEY STATUS
# ============================================================

DRIVER_SEQUENCE = [
    "On the Way to Pickup",
    "Patient Picked Up",
    "Arrived at Hospital",
    "Completed"
]


@app.patch("/emergencies/{emergency_id}/driver-status")
def update_driver_status(
    emergency_id: int,
    data: StatusInput
):
    if data.status not in DRIVER_SEQUENCE:
        raise HTTPException(400, "Invalid driver status")

    with transaction() as conn:
        emergency = conn.execute(
            "SELECT * FROM emergencies WHERE id=?",
            (emergency_id,)
        ).fetchone()

        if not emergency or not emergency["ambulance_id"]:
            raise HTTPException(404, "Assigned emergency not found")

        if emergency["status"] == "Completed":
            raise HTTPException(400, "This emergency is already completed")

        current = emergency["driver_status"]

        if data.status == "Completed":
            raise HTTPException(
                400,
                "Driver completion is handled automatically when the hospital confirms Handover Completed."
            )

        expected_index = (
            DRIVER_SEQUENCE.index(current) + 1
            if current in DRIVER_SEQUENCE else 0
        )

        if expected_index >= len(DRIVER_SEQUENCE) - 1:
            raise HTTPException(
                400,
                "The driver has already reached the hospital. Hospital handover is required to complete the journey."
            )

        if DRIVER_SEQUENCE[expected_index] != data.status:
            raise HTTPException(
                400,
                f"Invalid journey progression. Next expected status: {DRIVER_SEQUENCE[expected_index]}"
            )

        conn.execute("""
            UPDATE emergencies
            SET driver_status=?,status=?
            WHERE id=?
        """, (
            data.status,
            data.status,
            emergency_id
        ))

    return {"message": "Driver status updated successfully"}


# ============================================================
# HOSPITAL STATUS AND AUTOMATIC HANDOVER COMPLETION
# ============================================================

HOSPITAL_SEQUENCE = [
    "Alert Received",
    "Acknowledged",
    "Preparation Started",
    "Ready for Arrival",
    "Patient Arrived",
    "Handover Completed"
]


@app.patch("/emergencies/{emergency_id}/hospital-status")
def update_hospital_status(
    emergency_id: int,
    data: StatusInput
):
    allowed = HOSPITAL_SEQUENCE + ["Unavailable / Redirect Required"]

    if data.status not in allowed:
        raise HTTPException(400, "Invalid hospital status")

    with transaction() as conn:
        emergency = conn.execute(
            "SELECT * FROM emergencies WHERE id=?",
            (emergency_id,)
        ).fetchone()

        if not emergency or not emergency["hospital_id"]:
            raise HTTPException(404, "Hospital assignment not found")

        if emergency["status"] == "Completed":
            raise HTTPException(400, "Completed emergency cannot be updated")

        current = emergency["hospital_status"]

        # ----------------------------------------------------
        # HOSPITAL REDIRECTION
        # ----------------------------------------------------

        if data.status == "Unavailable / Redirect Required":

            if emergency["bed_occupied"]:
                raise HTTPException(
                    400,
                    "An occupied bed cannot be released through redirection. Complete the hospital bed release process first."
                )

            if emergency["bed_reserved"]:
                conn.execute("""
                    UPDATE hospitals
                    SET available_beds=available_beds+1
                    WHERE id=?
                """, (emergency["hospital_id"],))

            conn.execute("""
                UPDATE emergencies
                SET hospital_status='Unavailable / Redirect Required',
                    bed_reserved=0
                WHERE id=?
            """, (emergency_id,))

            return {
                "message": "Hospital marked unavailable. Bed reservation released.",
                "hospital_status": "Unavailable / Redirect Required"
            }

        # ----------------------------------------------------
        # NORMAL HOSPITAL STATUS PROGRESSION
        # ----------------------------------------------------

        if current not in HOSPITAL_SEQUENCE:
            raise HTTPException(
                400,
                "Hospital status cannot continue after redirection."
            )

        expected_index = HOSPITAL_SEQUENCE.index(current) + 1

        if expected_index >= len(HOSPITAL_SEQUENCE):
            raise HTTPException(
                400,
                "Hospital handover has already been completed."
            )

        if HOSPITAL_SEQUENCE[expected_index] != data.status:
            raise HTTPException(
                400,
                f"Invalid hospital progression. Next expected status: {HOSPITAL_SEQUENCE[expected_index]}"
            )

        # ----------------------------------------------------
        # PATIENT ARRIVAL AND BED OCCUPANCY
        # ----------------------------------------------------

        if data.status == "Patient Arrived":

            if emergency["driver_status"] != "Arrived at Hospital":
                raise HTTPException(
                    400,
                    "Driver must confirm arrival at the hospital first."
                )

            if not emergency["bed_reserved"]:
                raise HTTPException(
                    400,
                    "No bed reservation exists for this emergency."
                )

            if not emergency["bed_occupied"]:

                conn.execute("""
                    UPDATE hospitals
                    SET occupied_beds=occupied_beds+1
                    WHERE id=?
                """, (emergency["hospital_id"],))

                conn.execute("""
                    UPDATE emergencies
                    SET bed_occupied=1
                    WHERE id=?
                """, (emergency_id,))

            conn.execute("""
                UPDATE emergencies
                SET hospital_status='Patient Arrived'
                WHERE id=?
            """, (emergency_id,))

            return {
                "message": "Patient arrival confirmed. Hospital bed marked occupied.",
                "hospital_status": "Patient Arrived",
                "bed_occupied": True
            }

        # ----------------------------------------------------
        # AUTOMATIC HANDOVER COMPLETION
        # ----------------------------------------------------

        if data.status == "Handover Completed":

            if emergency["driver_status"] != "Arrived at Hospital":
                raise HTTPException(
                    400,
                    "Driver must confirm arrival at the hospital before handover completion."
                )

            if not emergency["bed_occupied"]:
                raise HTTPException(
                    400,
                    "Patient arrival and hospital bed occupancy must be confirmed before completing handover."
                )

            ambulance_id = emergency["ambulance_id"]

            if not ambulance_id:
                raise HTTPException(
                    400,
                    "No ambulance is assigned to this emergency."
                )

            ambulance = conn.execute(
                "SELECT * FROM ambulances WHERE id=?",
                (ambulance_id,)
            ).fetchone()

            if not ambulance:
                raise HTTPException(
                    404,
                    "Assigned ambulance was not found."
                )

            # Update all completion statuses in the same transaction.
            conn.execute("""
                UPDATE emergencies
                SET hospital_status='Handover Completed',
                    driver_status='Completed',
                    status='Completed'
                WHERE id=?
            """, (emergency_id,))

            # Release the ambulance for the next emergency.
            conn.execute("""
                UPDATE ambulances
                SET status='Available'
                WHERE id=?
            """, (ambulance_id,))

            # IMPORTANT:
            # The hospital bed remains occupied.
            # It is released only through /bed-released.

            return {
                "message": "Hospital handover completed. Emergency completed and ambulance released successfully.",
                "hospital_status": "Handover Completed",
                "driver_status": "Completed",
                "emergency_status": "Completed",
                "ambulance_id": ambulance_id,
                "ambulance_status": "Available",
                "bed_occupied": True
            }

        # ----------------------------------------------------
        # OTHER HOSPITAL STATUS UPDATES
        # ----------------------------------------------------

        conn.execute("""
            UPDATE emergencies
            SET hospital_status=?
            WHERE id=?
        """, (data.status, emergency_id))

    return {
        "message": "Hospital status updated successfully",
        "hospital_status": data.status
    }


# ============================================================
# HOSPITAL EMERGENCY NOTIFICATIONS
# ============================================================

@app.get("/hospital-emergencies")
def hospital_emergencies():
    return rows("""
        SELECT
            e.*,
            h.name AS hospital_name,
            h.address AS hospital_address,
            h.specialization AS hospital_specialization,
            h.total_beds AS hospital_total_beds,
            h.available_beds AS hospital_available_beds,
            h.occupied_beds AS hospital_occupied_beds
        FROM emergencies e
        LEFT JOIN hospitals h ON e.hospital_id=h.id
        WHERE e.hospital_id IS NOT NULL
        ORDER BY e.id DESC
    """)


# ============================================================
# COMPLETE EMERGENCY
# Compatibility endpoint
# ============================================================

@app.post("/emergencies/{emergency_id}/complete")
def complete_emergency(emergency_id: int):
    with transaction() as conn:
        emergency = conn.execute(
            "SELECT * FROM emergencies WHERE id=?",
            (emergency_id,)
        ).fetchone()

        if not emergency:
            raise HTTPException(404, "Emergency not found")

        if emergency["status"] == "Completed":
            raise HTTPException(400, "Emergency is already completed")

        if not emergency["ambulance_id"]:
            raise HTTPException(
                400,
                "No ambulance is assigned to this emergency"
            )

        if emergency["hospital_status"] != "Handover Completed":
            raise HTTPException(
                400,
                "Hospital handover must be completed first."
            )

        if emergency["driver_status"] != "Arrived at Hospital":
            raise HTTPException(
                400,
                "Driver must confirm arrival at hospital first."
            )

        conn.execute("""
            UPDATE emergencies
            SET status='Completed',driver_status='Completed'
            WHERE id=?
        """, (emergency_id,))

        conn.execute("""
            UPDATE ambulances
            SET status='Available'
            WHERE id=?
        """, (emergency["ambulance_id"],))

    return {
        "message": "Emergency completed and ambulance released"
    }


# ============================================================
# HOSPITAL BED DISCHARGE
# ============================================================

@app.post("/emergencies/{emergency_id}/bed-released")
def release_hospital_bed(emergency_id: int):
    with transaction() as conn:
        emergency = conn.execute(
            "SELECT * FROM emergencies WHERE id=?",
            (emergency_id,)
        ).fetchone()

        if not emergency:
            raise HTTPException(404, "Emergency not found")

        if not emergency["bed_occupied"]:
            raise HTTPException(
                400,
                "No occupied bed is linked to this emergency"
            )

        conn.execute("""
            UPDATE hospitals
            SET occupied_beds=MAX(occupied_beds-1,0),
                available_beds=available_beds+1
            WHERE id=?
        """, (emergency["hospital_id"],))

        conn.execute("""
            UPDATE emergencies
            SET bed_occupied=0,bed_reserved=0
            WHERE id=?
        """, (emergency_id,))

    return {"message": "Hospital bed released successfully"}


# ============================================================
# DASHBOARD SUMMARY
# ============================================================

@app.get("/dashboard-summary")
def dashboard_summary():
    result = {}

    queries = {
        "total_emergencies": "SELECT COUNT(*) AS count FROM emergencies",
        "pending_emergencies": """
            SELECT COUNT(*) AS count FROM emergencies
            WHERE status!='Completed' AND ambulance_id IS NULL
        """,
        "active_emergencies": """
            SELECT COUNT(*) AS count FROM emergencies
            WHERE ambulance_id IS NOT NULL AND status!='Completed'
        """,
        "completed_emergencies": """
            SELECT COUNT(*) AS count FROM emergencies
            WHERE status='Completed'
        """,
        "available_ambulances": """
            SELECT COUNT(*) AS count FROM ambulances
            WHERE status='Available'
        """,
        "assigned_ambulances": """
            SELECT COUNT(*) AS count FROM ambulances
            WHERE status='Assigned'
        """
    }

    for key, query in queries.items():
        result[key] = row(query)["count"]

    return result
@app.delete("/emergencies/{emergency_id}")
def delete_emergency(emergency_id: int):
    with transaction() as conn:
        emergency = conn.execute(
            "SELECT id FROM emergencies WHERE id = ?",
            (emergency_id,)
        ).fetchone()

        if not emergency:
            raise HTTPException(
                status_code=404,
                detail="Emergency not found"
            )

        # Delete linked uploaded-image records
        conn.execute(
            "DELETE FROM emergency_images WHERE emergency_id = ?",
            (emergency_id,)
        )

        # Delete the emergency
        conn.execute(
            "DELETE FROM emergencies WHERE id = ?",
            (emergency_id,)
        )

    return {
        "message": "Test emergency deleted successfully",
        "emergency_id": emergency_id
    }
@app.post("/reset-ambulances")
def reset_ambulances():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    cursor.execute("""
        UPDATE ambulances
        SET status = 'Available'
        WHERE id IN ('AMB-01', 'AMB-02', 'AMB-03', 'AMB-04')
    """)

    conn.commit()
    conn.close()

    return {
        "message": "Ambulance statuses reset successfully",
        "status": "Available"
    }@app.post("/reset-ambulances")
def reset_ambulances():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    cursor.execute("""
        UPDATE ambulances
        SET status = 'Available'
        WHERE id IN ('AMB-01', 'AMB-02', 'AMB-03', 'AMB-04')
    """)

    conn.commit()
    conn.close()

    return {
        "message": "Ambulance statuses updated",
        "status": "Available"
    }