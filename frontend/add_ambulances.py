import sqlite3

DB_PATH = r"C:\minipro\ambulance.db"

connection = sqlite3.connect(DB_PATH)
cursor = connection.cursor()

new_ambulances = [
    ("AMB-05", "Davanagere North", "Available"),
    ("AMB-06", "Davanagere South", "Available"),
]

for ambulance in new_ambulances:
    cursor.execute(
        """
        INSERT OR IGNORE INTO ambulances (id, location, status)
        VALUES (?, ?, ?)
        """,
        ambulance
    )

connection.commit()

cursor.execute("SELECT * FROM ambulances")
print("Current ambulance records:")
for row in cursor.fetchall():
    print(row)

connection.close()cd C:\minipro\frontend