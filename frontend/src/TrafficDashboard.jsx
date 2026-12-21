
import { useEffect, useMemo, useState } from 'react'
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  CircleMarker,
  useMap
} from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

const API = 'http://127.0.0.1:8000'
const PRIORITY_DISTANCE = 500

const routes = [
  {
    id: 1,
    name: 'Main Road',
    distance: 4.2,
    baseMinutes: 10,
    trafficDelay: 8,
    traffic: 'Heavy',
    roadCondition: 'High traffic congestion',
    junctions: [
      { name: 'City Centre', progress: 0.25 },
      { name: 'Main Circle', progress: 0.48 },
      { name: 'Market Junction', progress: 0.72 },
      { name: 'Hospital Road', progress: 0.90 }
    ],
    path: [
      [14.4644, 75.9218],
      [14.4650, 75.9225],
      [14.4660, 75.9230],
      [14.4670, 75.9240],
      [14.4680, 75.9250],
      [14.4690, 75.9190]
    ],
    color: '#dc5555'
  },
  {
    id: 2,
    name: 'City Bypass',
    distance: 5.1,
    baseMinutes: 10,
    trafficDelay: 1,
    traffic: 'Low',
    roadCondition: 'Less traffic, smoother movement',
    junctions: [
      { name: 'Bypass Junction', progress: 0.40 },
      { name: 'Hospital Junction', progress: 0.82 }
    ],
    path: [
      [14.4644, 75.9218],
      [14.4635, 75.9195],
      [14.4640, 75.9165],
      [14.4660, 75.9150],
      [14.4680, 75.9170],
      [14.4690, 75.9190]
    ],
    color: '#16a34a'
  },
  {
    id: 3,
    name: 'Alternative Road',
    distance: 6.0,
    baseMinutes: 11,
    trafficDelay: 4,
    traffic: 'Moderate',
    roadCondition: 'Moderate traffic near city junctions',
    junctions: [
      { name: 'Railway Junction', progress: 0.30 },
      { name: 'Central Junction', progress: 0.57 },
      { name: 'Hospital Road', progress: 0.85 }
    ],
    path: [
      [14.4644, 75.9218],
      [14.4620, 75.9230],
      [14.4610, 75.9250],
      [14.4640, 75.9270],
      [14.4670, 75.9260],
      [14.4690, 75.9190]
    ],
    color: '#2563eb'
  }
]

const trafficColors = {
  Low: '#16a34a',
  Moderate: '#d97706',
  Heavy: '#dc2626'
}

const ambulanceIcon = L.divIcon({
  className: 'ambulance-map-icon',
  html: '<div style="font-size:30px">🚑</div>',
  iconSize: [36, 36],
  iconAnchor: [18, 18]
})

const junctionIcon = L.divIcon({
  className: 'junction-map-icon',
  html: '<div style="font-size:24px">🚦</div>',
  iconSize: [30, 30],
  iconAnchor: [15, 15]
})

function haversine(a, b) {
  const R = 6371000
  const rad = value => value * Math.PI / 180

  const lat1 = rad(a[0])
  const lat2 = rad(b[0])
  const dLat = rad(b[0] - a[0])
  const dLon = rad(b[1] - a[1])

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) *
    Math.cos(lat2) *
    Math.sin(dLon / 2) ** 2

  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

function interpolatePosition(path, progress) {
  if (progress <= 0) return path[0]
  if (progress >= 1) return path[path.length - 1]

  const lengths = path.slice(0, -1).map((point, index) =>
    haversine(point, path[index + 1])
  )

  const total = lengths.reduce((sum, value) => sum + value, 0)
  let remaining = total * progress

  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i]) {
      const ratio = remaining / lengths[i]

      return [
        path[i][0] + (path[i + 1][0] - path[i][0]) * ratio,
        path[i][1] + (path[i + 1][1] - path[i][1]) * ratio
      ]
    }

    remaining -= lengths[i]
  }

  return path[path.length - 1]
}

function FitRoute({ path }) {
  const map = useMap()

  useEffect(() => {
    if (path?.length) {
      map.fitBounds(path, { padding: [35, 35] })
    }
  }, [map, path])

  return null
}

function getSignalStatus(distance, passed, active) {
  if (passed) {
    return {
      status: 'RED',
      message: 'Ambulance passed. Normal signal cycle.'
    }
  }

  if (active && distance <= PRIORITY_DISTANCE) {
    return {
      status: 'GREEN',
      message: 'Ambulance priority demonstration activated.'
    }
  }

  return {
    status: 'RED',
    message: 'Waiting for ambulance approach.'
  }
}

async function predictRoute(route) {
  const response = await fetch(`${API}/predict-route`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      distance_km: route.distance,
      junctions: route.junctions.length,
      traffic_level: route.traffic,
      hour: new Date().getHours()
    })
  })

  if (!response.ok) {
    const message = await response.text()
    throw new Error(message || 'Route prediction failed')
  }

  return response.json()
}

export default function TrafficDashboard() {
  const [ambulances, setAmbulances] = useState([])
  const [selectedAmbulance, setSelectedAmbulance] = useState('')
  const [selectedRoute, setSelectedRoute] = useState(2)

  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState(0)
  const [notifications, setNotifications] = useState([])

  const [loadingAmbulances, setLoadingAmbulances] = useState(true)
  const [error, setError] = useState('')

  const [predictedRoutes, setPredictedRoutes] = useState([])
  const [predictionLoading, setPredictionLoading] = useState(false)
  const [predictionError, setPredictionError] = useState('')
  const [predictionCompleted, setPredictionCompleted] = useState(false)

  const route = useMemo(
    () => routes.find(item => item.id === selectedRoute) || routes[0],
    [selectedRoute]
  )

  const ambulancePosition = useMemo(
    () => interpolatePosition(route.path, progress),
    [route, progress]
  )

  const selectedPrediction = predictedRoutes.find(
    item => item.id === selectedRoute
  )

  const estimatedMinutes = selectedPrediction
    ? selectedPrediction.predictedETA
    : route.baseMinutes + route.trafficDelay

  const recommendedRoute = useMemo(() => {
    if (predictedRoutes.length === routes.length) {
      return predictedRoutes.reduce((best, item) =>
        item.predictedETA < best.predictedETA ? item : best
      )
    }

    return routes.reduce((best, item) =>
      item.baseMinutes + item.trafficDelay <
      best.baseMinutes + best.trafficDelay
        ? item
        : best
    )
  }, [predictedRoutes])

  useEffect(() => {
    async function loadAmbulances() {
      try {
        const response = await fetch(`${API}/ambulances`)

        if (!response.ok) {
          throw new Error('Could not load ambulances.')
        }

        const data = await response.json()
        setAmbulances(data)

        const available = data.find(item => item.status === 'Available')
        const first = available || data[0]

        if (first) {
          setSelectedAmbulance(String(first.id))
        }
      } catch (err) {
        setError(err.message)
      } finally {
        setLoadingAmbulances(false)
      }
    }

    loadAmbulances()
  }, [])

  const handlePredictRoutes = async () => {
    if (running) {
      setPredictionError('Pause the simulation before predicting routes.')
      return
    }

    setPredictionLoading(true)
    setPredictionError('')
    setPredictionCompleted(false)

    try {
      const results = await Promise.all(
        routes.map(async item => {
          const prediction = await predictRoute(item)

          const eta = Number(
            prediction.predicted_eta_minutes ??
            prediction.predicted_eta ??
            prediction.estimated_minutes
          )

          if (!Number.isFinite(eta)) {
            throw new Error(`Invalid ETA returned for ${item.name}.`)
          }

          return {
            ...item,
            predictedETA: Math.max(1, Math.round(eta * 10) / 10),
            predictedTraffic:
              prediction.predicted_traffic || item.traffic
          }
        })
      )

      setPredictedRoutes(results)
      setPredictionCompleted(true)
    } catch (err) {
      console.error('Random Forest prediction error:', err)
      setPredictionError(
        err.message || 'Could not connect to the prediction API.'
      )
      setPredictedRoutes([])
    } finally {
      setPredictionLoading(false)
    }
  }

  useEffect(() => {
    if (!running) return

    const timer = setInterval(() => {
      setProgress(previous => {
        const next = Math.min(previous + 0.0025, 1)

        if (next >= 1) {
          setRunning(false)
        }

        return next
      })
    }, 100)

    return () => clearInterval(timer)
  }, [running])

  const junctionData = useMemo(() => {
    return route.junctions.map((junction, index) => {
      const junctionPosition = interpolatePosition(
        route.path,
        junction.progress
      )

      const distance = Math.max(
        0,
        (junction.progress - progress) * route.distance * 1000
      )

      const passed = progress > junction.progress + 0.01

      const signal = getSignalStatus(
        distance,
        passed,
        running || progress > 0
      )

      return {
        ...junction,
        id: `${route.id}-${index}`,
        position: junctionPosition,
        distance,
        passed,
        ...signal
      }
    })
  }, [route, progress, running])

  useEffect(() => {
    if (progress === 0) return

    junctionData.forEach(junction => {
      if (
        !junction.passed &&
        junction.distance <= PRIORITY_DISTANCE
      ) {
        setNotifications(previous =>
          previous.includes(junction.id)
            ? previous
            : [...previous, junction.id]
        )
      }
    })
  }, [junctionData, progress])

  const startSimulation = () => {
    if (!selectedAmbulance) {
      setError('Please select an ambulance first.')
      return
    }

    if (progress >= 1) {
      setProgress(0)
      setNotifications([])
    }

    setError('')
    setRunning(true)
  }

  const pauseSimulation = () => {
    setRunning(false)
  }

  const resetSimulation = () => {
    setRunning(false)
    setProgress(0)
    setNotifications([])
  }

  const changeRoute = id => {
    setRunning(false)
    setProgress(0)
    setNotifications([])
    setSelectedRoute(id)
  }

  const formatDistance = value => {
    if (value >= 1000) {
      return `${(value / 1000).toFixed(2)} km`
    }

    return `${Math.round(value)} m`
  }

  return (
    <div className="traffic-dashboard">

      <style>{`
        .traffic-dashboard {
          width: 100%;
          min-width: 0;
          padding: 12px;
          box-sizing: border-box;
          color: #382b4b;
        }

        .traffic-dashboard * {
          box-sizing: border-box;
        }

        .traffic-dashboard .traffic-panel {
          background: #fdf9f2;
          border: 1px solid #e5d8c9;
          border-radius: 13px;
          padding: 16px;
          margin-bottom: 18px;
          min-width: 0;
          box-shadow: 0 3px 10px rgba(55, 35, 75, 0.06);
        }

        .traffic-dashboard .traffic-panel > h3 {
          color: #563875;
          font-size: 18px;
          margin: 0 0 12px;
        }

        .traffic-dashboard .traffic-panel > p {
          color: #665b70;
          font-size: 13px;
        }

        /* ROUTE CARDS */

        .traffic-dashboard .route-comparison-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
          margin-top: 15px;
        }

        .traffic-dashboard .route-option {
          display: block;
          width: 100%;
          min-width: 0;
          padding: 15px;
          text-align: left;
          border: 2px solid #dfd2e9;
          border-radius: 12px;
          background: #fff;
          color: #382b4b;
          cursor: pointer;
          transition: 0.2s ease;
        }

        .traffic-dashboard .route-option:hover {
          border-color: #8060a5;
          box-shadow: 0 3px 12px rgba(75, 45, 105, 0.12);
        }

        .traffic-dashboard .route-option.route-selected {
          border: 2px solid #8060a5;
          background: #f4edf9;
        }

        .traffic-dashboard .route-option.route-selected.route-recommended-card {
          border-color: #16a34a;
          background: #eff9f0;
        }

        .traffic-dashboard .route-card-heading {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          flex-wrap: wrap;
          gap: 8px;
          margin-bottom: 14px;
        }

        .traffic-dashboard .route-card-heading > strong {
          color: #563875;
          font-size: 17px;
        }

        .traffic-dashboard .route-recommended {
          display: inline-block;
          padding: 5px 8px;
          border-radius: 20px;
          background: #dcfce7;
          color: #166534;
          font-size: 10px;
          font-weight: 800;
        }

        .traffic-dashboard .route-details-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 7px;
          margin: 12px 0;
        }

        .traffic-dashboard .route-details-grid > div {
          min-width: 0;
          padding: 9px 5px;
          text-align: center;
          border-radius: 8px;
          background: #f3eef7;
        }

        .traffic-dashboard .route-details-grid strong {
          display: block;
          color: #563875;
          font-size: 16px;
          overflow-wrap: anywhere;
        }

        .traffic-dashboard .route-details-grid small {
          display: block;
          color: #71647c;
          font-size: 10px;
          margin-top: 4px;
        }

        .traffic-dashboard .route-traffic-info {
          display: flex;
          align-items: center;
          gap: 8px;
          margin: 12px 0 8px;
          color: #382b4b;
          font-size: 13px;
        }

        .traffic-dashboard .traffic-condition-dot {
          width: 11px;
          height: 11px;
          flex-shrink: 0;
          border-radius: 50%;
        }

        .traffic-dashboard .route-option > small {
          display: block;
          color: #665b70;
          line-height: 1.5;
          font-size: 11px;
        }

        /* BUTTONS AND MESSAGES */

        .traffic-dashboard .simulation-buttons {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 15px;
        }

        .traffic-dashboard .simulation-buttons button {
          min-height: 40px;
          padding: 10px 15px;
          border: none;
          border-radius: 8px;
          background: #65418b;
          color: white;
          font-weight: 700;
          cursor: pointer;
        }

        .traffic-dashboard .simulation-buttons button:hover {
          background: #4f326f;
        }

        .traffic-dashboard .simulation-buttons button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .traffic-dashboard .traffic-message {
          padding: 12px;
          margin-top: 12px;
          border-radius: 9px;
          background: #f0e9f6;
          border: 1px solid #dfd2e9;
          color: #563875;
          font-size: 13px;
          line-height: 1.6;
          overflow-wrap: anywhere;
        }

        /* MAP AND CONTROLS */

        .traffic-dashboard .traffic-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.25fr) minmax(280px, 0.85fr);
          gap: 18px;
          align-items: start;
          margin-bottom: 18px;
        }

        .traffic-dashboard .traffic-map-container {
          min-width: 0;
          padding: 10px;
          background: #fdf9f2;
          border: 1px solid #e5d8c9;
          border-radius: 13px;
          overflow: hidden;
        }

        .traffic-dashboard .traffic-map-container .leaflet-container {
          width: 100%;
          height: 430px;
          border-radius: 9px;
          z-index: 1;
        }

        .traffic-dashboard .map-legend {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          padding: 11px 5px 3px;
          color: #563875;
          font-size: 12px;
          font-weight: 600;
        }

        .traffic-dashboard .traffic-controls {
          display: flex;
          flex-direction: column;
          gap: 14px;
          min-width: 0;
        }

        .traffic-dashboard .traffic-controls .traffic-panel {
          margin: 0;
        }

        .traffic-dashboard .traffic-controls select {
          width: 100%;
          min-height: 43px;
          padding: 9px;
          border: 2px solid #cbb9dc;
          border-radius: 8px;
          background: #fff;
          color: #382b4b;
          font-size: 13px;
        }

        .traffic-dashboard .ambulance-selection-box {
          padding: 12px;
          border: 2px solid #8060a5;
          border-radius: 10px;
          background: #f4edf9;
        }

        .traffic-dashboard .ambulance-selection-box label {
          display: block;
          margin-bottom: 8px;
          color: #563875;
          font-weight: 700;
          font-size: 13px;
        }

        .traffic-dashboard .progress-heading {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          color: #563875;
          font-size: 13px;
          margin: 15px 0 8px;
        }

        .traffic-dashboard .progress-heading strong {
          font-size: 17px;
        }

        .traffic-dashboard .progress-track {
          width: 100%;
          height: 13px;
          background: #e7ddec;
          border-radius: 20px;
          overflow: hidden;
          margin-bottom: 12px;
        }

        .traffic-dashboard .progress-fill {
          height: 100%;
          border-radius: 20px;
          background: #16a34a;
          transition: width 0.15s linear;
        }

        .traffic-dashboard .simulation-detail {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          padding: 9px 0;
          border-bottom: 1px solid #e9dff0;
          font-size: 12px;
        }

        .traffic-dashboard .simulation-detail span {
          color: #71647c;
        }

        .traffic-dashboard .simulation-detail strong {
          text-align: right;
          color: #563875;
        }

        /* SIGNAL CARDS */

        .traffic-dashboard .signal-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
        }

        .traffic-dashboard .signal-card {
          min-width: 0;
          padding: 14px;
          border: 1px solid #e5d8c9;
          border-radius: 11px;
          background: #fff;
          text-align: center;
          overflow-wrap: anywhere;
        }

        .traffic-dashboard .signal-card.signal-green {
          border: 2px solid #16a34a;
          background: #eff9f0;
        }

        .traffic-dashboard .signal-card.signal-red {
          border: 2px solid #dc5555;
          background: #fff2f0;
        }

        .traffic-dashboard .signal-card h4 {
          color: #563875;
          font-size: 14px;
          margin: 0 0 12px;
        }

        .traffic-dashboard .signal-lights {
          display: flex;
          justify-content: center;
          gap: 7px;
          padding: 9px;
          width: fit-content;
          margin: 0 auto 10px;
          background: #38343c;
          border-radius: 20px;
        }

        .traffic-dashboard .signal-light {
          width: 17px;
          height: 17px;
          border-radius: 50%;
          background: #777;
          opacity: 0.35;
        }

        .traffic-dashboard .signal-light.red.signal-active {
          background: #ef4444;
          opacity: 1;
          box-shadow: 0 0 8px #ef4444;
        }

        .traffic-dashboard .signal-light.green.signal-active {
          background: #22c55e;
          opacity: 1;
          box-shadow: 0 0 8px #22c55e;
        }

        .traffic-dashboard .signal-card h3 {
          font-size: 19px;
          margin: 8px 0;
        }

        .traffic-dashboard .signal-card p {
          color: #665b70;
          font-size: 12px;
          line-height: 1.5;
          margin: 6px 0;
        }

        .traffic-dashboard .signal-card > strong {
          display: block;
          color: #166534;
          font-size: 11px;
          margin-top: 8px;
        }

        .traffic-dashboard .traffic-note {
          padding: 13px;
          margin-top: 16px;
          border: 1px solid #e5d8c9;
          border-radius: 10px;
          background: #f5f0e8;
          color: #665b70;
          font-size: 12px;
          line-height: 1.6;
        }

        @media (max-width: 1050px) {
          .traffic-dashboard .traffic-layout {
            grid-template-columns: 1fr;
          }

          .traffic-dashboard .traffic-controls {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 750px) {
          .traffic-dashboard .route-comparison-grid {
            grid-template-columns: 1fr;
          }

          .traffic-dashboard .signal-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .traffic-dashboard .traffic-controls {
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 480px) {
          .traffic-dashboard .signal-grid {
            grid-template-columns: 1fr;
          }

          .traffic-dashboard .traffic-map-container .leaflet-container {
            height: 320px;
          }

          .traffic-dashboard .route-details-grid strong {
            font-size: 14px;
          }
        }
      `}</style>

      <div className="section-heading">
        <h2>🚦 Smart Traffic Coordination</h2>
        <p>
          Route comparison, AI-based ETA prediction and ambulance
          traffic signal priority simulation.
        </p>
      </div>

      {error && (
        <div className="traffic-message">{error}</div>
      )}

      {/* ROUTE COMPARISON */}

      <div className="traffic-panel">
        <h3>🛣️ Available Routes and Traffic Conditions</h3>
        <p>
          Compare road distance, traffic conditions, junctions
          and estimated travel time.
        </p>

        <div className="route-comparison-grid">
          {routes.map(item => {
            const prediction = predictedRoutes.find(
              result => result.id === item.id
            )

            const isRecommended = item.id === recommendedRoute.id
            const isSelected = item.id === selectedRoute

            const displayTraffic = prediction
              ? prediction.predictedTraffic
              : item.traffic

            return (
              <button
                type="button"
                key={item.id}
                className={`route-option ${
                  isSelected ? 'route-selected' : ''
                } ${
                  isSelected && isRecommended
                    ? 'route-recommended-card'
                    : ''
                }`}
                disabled={running}
                onClick={() => changeRoute(item.id)}
              >
                <div className="route-card-heading">
                  <strong>{item.name}</strong>

                  {isRecommended && (
                    <span className="route-recommended">
                      {predictionCompleted
                        ? 'AI Recommended'
                        : 'Demo Recommended'}
                    </span>
                  )}
                </div>

                <div className="route-details-grid">
                  <div>
                    <strong>{item.distance} km</strong>
                    <small>Distance</small>
                  </div>

                  <div>
                    <strong>
                      {prediction
                        ? `${prediction.predictedETA} min`
                        : `${item.baseMinutes + item.trafficDelay} min`}
                    </strong>
                    <small>
                      {prediction ? 'Predicted ETA' : 'Demo ETA'}
                    </small>
                  </div>

                  <div>
                    <strong>{item.junctions.length}</strong>
                    <small>Junctions</small>
                  </div>
                </div>

                <div className="route-traffic-info">
                  <span
                    className="traffic-condition-dot"
                    style={{
                      background: trafficColors[displayTraffic] || '#777'
                    }}
                  />
                  <strong>{displayTraffic} Traffic</strong>
                </div>

                <small>{item.roadCondition}</small>
              </button>
            )
          })}
        </div>

        <div className="simulation-buttons">
          <button
            type="button"
            onClick={handlePredictRoutes}
            disabled={predictionLoading || running}
          >
            {predictionLoading
              ? 'Predicting Routes...'
              : '🤖 Predict Routes Using Random Forest'}
          </button>
        </div>

        {predictionError && (
          <div className="traffic-message">
            {predictionError}
          </div>
        )}

        {predictionCompleted && (
          <div className="traffic-message">
            <strong>🤖 Random Forest Prediction Completed</strong>
            <br />
            Recommended route: {recommendedRoute.name}
            <br />
            Predicted ETA: {recommendedRoute.predictedETA} minutes
            <br />
            Predicted traffic: {recommendedRoute.predictedTraffic}
            <br />
            Recommendation is based on the lowest model-predicted ETA.
          </div>
        )}

        {!predictionCompleted && (
          <div className="traffic-message">
            <strong>Current demonstration recommendation:</strong>{' '}
            {recommendedRoute.name} —{' '}
            {recommendedRoute.baseMinutes + recommendedRoute.trafficDelay} minutes.
            Click the Random Forest button to request model predictions.
          </div>
        )}
      </div>

      {/* MAP AND SIMULATION CONTROLS */}

      <div className="traffic-layout">

        <div className="traffic-map-container">
          <MapContainer
            center={[14.465, 75.922]}
            zoom={14}
            scrollWheelZoom={true}
          >
            <TileLayer
              attribution="&copy; OpenStreetMap contributors"
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />

            <FitRoute path={route.path} />

            <Polyline
              positions={route.path}
              pathOptions={{
                color: route.color,
                weight: 5,
                opacity: 0.85
              }}
            />

            {junctionData.map(junction => (
              <CircleMarker
                key={`circle-${junction.id}`}
                center={junction.position}
                radius={12}
                pathOptions={{
                  color: junction.status === 'GREEN'
                    ? '#16a34a'
                    : '#dc2626',
                  fillOpacity: 0.3
                }}
              />
            ))}

            {junctionData.map(junction => (
              <Marker
                key={junction.id}
                position={junction.position}
                icon={junctionIcon}
              >
                <Popup>
                  <strong>{junction.name}</strong>
                  <br />
                  Signal: {junction.status}
                  <br />
                  Distance: {formatDistance(junction.distance)}
                  <br />
                  {junction.message}
                </Popup>
              </Marker>
            ))}

            <Marker
              position={ambulancePosition}
              icon={ambulanceIcon}
            >
              <Popup>
                Ambulance
                <br />
                Journey: {Math.round(progress * 100)}%
              </Popup>
            </Marker>
          </MapContainer>

          <div className="map-legend">
            <span>🚑 Ambulance</span>
            <span>🚦 Junction</span>
            <span>🟢 Priority signal demonstration</span>
          </div>
        </div>

        <div className="traffic-controls">

          {/* AMBULANCE SELECTION */}

          <div className="traffic-panel">
            <h3>🚑 Ambulance Selection</h3>

            <div className="ambulance-selection-box">
              <label>Select Ambulance</label>

              {loadingAmbulances ? (
                <p>Loading ambulances...</p>
              ) : (
                <select
                  value={selectedAmbulance}
                  disabled={running}
                  onChange={event =>
                    setSelectedAmbulance(event.target.value)
                  }
                >
                  <option value="">Select Ambulance</option>

                  {ambulances.map(item => (
                    <option
                      key={item.id}
                      value={String(item.id)}
                    >
                      {item.ambulance_number ||
                        item.vehicle_number ||
                        item.id}
                      {' - '}
                      {item.status}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* SIMULATION CONTROLS */}

          <div className="traffic-panel">
            <h3>🎮 Simulation Controls</h3>

            <div className="progress-heading">
              <span>Journey Progress</span>
              <strong>{Math.round(progress * 100)}%</strong>
            </div>

            <div className="progress-track">
              <div
                className="progress-fill"
                style={{
                  width: `${progress * 100}%`
                }}
              />
            </div>

            <div className="simulation-detail">
              <span>Distance travelled</span>
              <strong>
                {formatDistance(route.distance * 1000 * progress)}
              </strong>
            </div>

            <div className="simulation-detail">
              <span>Selected route</span>
              <strong>{route.name}</strong>
            </div>

            <div className="simulation-detail">
              <span>
                {predictionCompleted
                  ? 'Predicted ETA'
                  : 'Demonstration ETA'}
              </span>
              <strong>{estimatedMinutes} minutes</strong>
            </div>

            <div className="simulation-detail">
              <span>Priority threshold</span>
              <strong>500 metres</strong>
            </div>

            <div className="simulation-buttons">
              {!running ? (
                <button
                  type="button"
                  onClick={startSimulation}
                >
                  ▶ Start Simulation
                </button>
              ) : (
                <button
                  type="button"
                  onClick={pauseSimulation}
                >
                  ⏸ Pause
                </button>
              )}

              <button
                type="button"
                onClick={resetSimulation}
              >
                ↻ Reset
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* TRAFFIC SIGNAL STATUS */}

      <div className="traffic-panel">
        <h3>🚦 Traffic Signal Status</h3>

        <div className="signal-grid">
          {junctionData.map(junction => (
            <div
              className={`signal-card ${
                junction.status === 'GREEN'
                  ? 'signal-green'
                  : 'signal-red'
              }`}
              key={junction.id}
            >
              <h4>{junction.name}</h4>

              <div className="signal-lights">
                <span
                  className={`signal-light red ${
                    junction.status === 'RED'
                      ? 'signal-active'
                      : ''
                  }`}
                />

                <span className="signal-light" />

                <span
                  className={`signal-light green ${
                    junction.status === 'GREEN'
                      ? 'signal-active'
                      : ''
                  }`}
                />
              </div>

              <h3
                style={{
                  color: junction.status === 'GREEN'
                    ? '#16a34a'
                    : '#dc2626'
                }}
              >
                {junction.status}
              </h3>

              <p>{junction.message}</p>

              <p>
                Ambulance distance:{' '}
                {formatDistance(junction.distance)}
              </p>

              {junction.status === 'GREEN' && (
                <strong>
                  🚨 Priority demonstration active
                </strong>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* JUNCTION NOTIFICATIONS */}

      <div className="traffic-panel">
        <h3>🔔 Junction Notifications</h3>

        {notifications.length === 0 ? (
          <p>
            No priority notifications yet.
            Start the ambulance simulation.
          </p>
        ) : (
          notifications.map(id => {
            const junction = junctionData.find(
              item => item.id === id
            )

            return (
              <div className="traffic-message" key={id}>
                🚨 Ambulance approaching {junction?.name}.
                Signal priority demonstration activated.
              </div>
            )
          })
        )}
      </div>

      <div className="traffic-note">
        <strong>Prototype limitation:</strong>{' '}
        Routes, traffic inputs, junction positions and coordinates
        are illustrative demonstration data. Random Forest predictions
        use the backend's training data and are prototype estimates,
        not validated live traffic predictions. This simulation does
        not control actual traffic signals.
      </div>

    </div>
  )
}
