import { useState, useEffect, useCallback } from 'react'
import './App.css'
import 'leaflet/dist/leaflet.css'
import TrafficDashboard from './TrafficDashboard'
import HospitalManagement from './HospitalManagement'

const API = 'http://127.0.0.1:8000'

const DEMO_CREDENTIALS = [
  { role: 'Admin', username: 'admin', password: 'admin123' },
  { role: 'Driver', username: 'driver', password: 'driver123' },
  { role: 'Hospital', username: 'hospital', password: 'hospital123' }
]

const DRIVER_STATUSES = [
  'On the Way to Pickup',
  'Patient Picked Up',
  'Arrived at Hospital',
  'Completed'
]

const HOSPITAL_STATUSES = [
  'Alert Received',
  'Acknowledged',
  'Preparation Started',
  'Ready for Arrival',
  'Patient Arrived',
  'Handover Completed',
  'Unavailable / Redirect Required'
]

const EMPTY_FORM = {
  reporter_name: '',
  contact: '',
  emergency_type: 'Medical Emergency',
  reported_by: 'Victim',
  patient_condition: 'Stable',
  location: '',
  description: '',
  latitude: null,
  longitude: null
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API}${path}`, options)
  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(data.detail || data.message || 'Request failed')
  }

  return data
}

function App() {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem('ambulanceUser') || 'null')
    } catch {
      return null
    }
  })

  const [activeModule, setActiveModule] = useState(() =>
  user ? 'dashboard' : 'emergency'
)
  const [adminTab, setAdminTab] = useState('ambulance')

  const [emergencies, setEmergencies] = useState([])
  const [ambulances, setAmbulances] = useState([])
  const [hospitals, setHospitals] = useState([])
  const [hospitalEmergencies, setHospitalEmergencies] = useState([])
  const [recommendations, setRecommendations] = useState({})

  const [selectedAmbulances, setSelectedAmbulances] = useState({})
  const [selectedHospitals, setSelectedHospitals] = useState({})

  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [messageType, setMessageType] = useState('info')

  const [loginForm, setLoginForm] = useState({
    username: '',
    password: ''
  })

  const [form, setForm] = useState(EMPTY_FORM)
  const [imageFiles, setImageFiles] = useState([])

  const [capacityValues, setCapacityValues] = useState({})
  const [capacityLoading, setCapacityLoading] = useState(false)

  const notify = (text, type = 'info') => {
    setMessage(text)
    setMessageType(type)
  }

  const loadData = useCallback(async () => {
    try {
      const requests = [
        apiRequest('/emergencies'),
        apiRequest('/ambulances'),
        apiRequest('/hospitals')
      ]

      if (user) {
        requests.push(apiRequest('/hospital-emergencies'))
      }

      const result = await Promise.all(requests)

      setEmergencies(result[0])
      setAmbulances(result[1])
      setHospitals(result[2])

      if (user) {
        setHospitalEmergencies(result[3] || [])
      }
    } catch (error) {
      console.error(error)
      notify(
        'Unable to connect to the backend. Check that FastAPI is running.',
        'error'
      )
    }
  }, [user])

  useEffect(() => {
    loadData()

    const timer = setInterval(loadData, 5000)
    return () => clearInterval(timer)
  }, [loadData])

  // --------------------------------------------------
  // LOGIN AND LOGOUT
  // --------------------------------------------------

  const handleLogin = async event => {
    event.preventDefault()
    setLoading(true)
    setMessage('')

    try {
      const result = await apiRequest('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loginForm)
      })

      const loggedInUser = {
        username: result.username,
        role: result.role,
        linked_id: result.linked_id
      }

      setUser(loggedInUser)
      sessionStorage.setItem(
        'ambulanceUser',
        JSON.stringify(loggedInUser)
      )

      setActiveModule('dashboard')
      setLoginForm({ username: '', password: '' })
      notify(`Welcome, ${result.username}. Login successful.`, 'success')
    } catch (error) {
      notify(error.message, 'error')
    } finally {
      setLoading(false)
    }
  }

  const logout = () => {
    sessionStorage.removeItem('ambulanceUser')
    setUser(null)
    setActiveModule('emergency')
    setAdminTab('ambulance')
    setRecommendations({})
    notify('You have logged out.')
  }

  // --------------------------------------------------
  // PUBLIC EMERGENCY REPORTING
  // --------------------------------------------------

  const updateForm = event => {
    const { name, value } = event.target

    setForm(previous => ({
      ...previous,
      [name]: value
    }))
  }

  const getLocation = () => {
    if (!navigator.geolocation) {
      notify('Location is not supported by this browser.', 'error')
      return
    }

    navigator.geolocation.getCurrentPosition(
      position => {
        const latitude = position.coords.latitude
        const longitude = position.coords.longitude

        setForm(previous => ({
          ...previous,
          latitude,
          longitude,
          location: `${latitude}, ${longitude}`
        }))

        notify('Current location added successfully.', 'success')
      },
      () => {
        notify(
          'Unable to get your location. Please enter it manually.',
          'error'
        )
      },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  const submitEmergency = async event => {
    event.preventDefault()
    setLoading(true)
    setMessage('')

    try {
      const result = await apiRequest('/emergency', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form)
      })

      if (imageFiles.length > 0) {
        const imageData = new FormData()
        imageFiles.forEach(file => imageData.append('files', file))

        await apiRequest(`/emergencies/${result.id}/images`, {
          method: 'POST',
          body: imageData
        })
      }

      notify(
        `Emergency reported successfully. Your Emergency ID is ${result.id}.`,
        'success'
      )

      setForm(EMPTY_FORM)
      setImageFiles([])
      await loadData()
    } catch (error) {
      notify(error.message, 'error')
    } finally {
      setLoading(false)
    }
  }

  // --------------------------------------------------
  // ADMIN RECOMMENDATIONS AND MANUAL ASSIGNMENT
  // --------------------------------------------------

  const getRecommendation = async emergencyId => {
    try {
      const data = await apiRequest(
        `/emergencies/${emergencyId}/recommendation`
      )

      setRecommendations(previous => ({
        ...previous,
        [emergencyId]: data
      }))

      if (data.recommended_ambulance) {
        setSelectedAmbulances(previous => ({
          ...previous,
          [emergencyId]: data.recommended_ambulance.id
        }))
      }

      if (data.recommended_hospital) {
        setSelectedHospitals(previous => ({
          ...previous,
          [emergencyId]: data.recommended_hospital.id
        }))
      }

      notify(
        'Recommendations loaded. Admin must confirm the assignment manually.',
        'success'
      )
    } catch (error) {
      notify(error.message, 'error')
    }
  }

  const assignEmergency = async emergencyId => {
    const ambulanceId = selectedAmbulances[emergencyId]
    const hospitalId = selectedHospitals[emergencyId]

    if (!ambulanceId || !hospitalId) {
      notify('Please select both an ambulance and a hospital.', 'error')
      return
    }

    const ambulance = ambulances.find(
      item => String(item.id) === String(ambulanceId)
    )

    const hospital = hospitals.find(
      item => String(item.id) === String(hospitalId)
    )

    if (!ambulance || ambulance.status !== 'Available') {
      notify('Selected ambulance is not available. Refresh and select another.', 'error')
      await loadData()
      return
    }

    if (!hospital || Number(hospital.available_beds) <= 0) {
      notify('Selected hospital has no available beds.', 'error')
      await loadData()
      return
    }

    if (!window.confirm('Confirm this manual ambulance and hospital assignment?')) {
      return
    }

    setLoading(true)

    try {
      await apiRequest(`/emergencies/${emergencyId}/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ambulance_id: ambulanceId,
          hospital_id: hospitalId
        })
      })

      notify('Ambulance and hospital assigned successfully.', 'success')
      await loadData()
    } catch (error) {
      notify(error.message, 'error')
      await loadData()
    } finally {
      setLoading(false)
    }
  }

  // --------------------------------------------------
  // DRIVER JOURNEY MANAGEMENT
  // --------------------------------------------------

  const updateDriverStatus = async (emergencyId, status) => {
    const emergency = emergencies.find(
      item => Number(item.id) === Number(emergencyId)
    )

    if (
      status === 'Completed' &&
      emergency?.hospital_status !== 'Handover Completed'
    ) {
      notify(
        'Hospital handover must be completed before the driver can complete the journey.',
        'error'
      )
      return
    }

    setLoading(true)

    try {
      await apiRequest(`/emergencies/${emergencyId}/driver-status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      })

      notify(`Driver journey updated: ${status}`, 'success')
      await loadData()
    } catch (error) {
      notify(error.message, 'error')
    } finally {
      setLoading(false)
    }
  }

  const updateDriverLocation = async ambulanceId => {
    if (!navigator.geolocation) {
      notify('Location is not supported by this browser.', 'error')
      return
    }

    navigator.geolocation.getCurrentPosition(
      async position => {
        try {
          await apiRequest(`/ambulances/${ambulanceId}/location`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
              location: 'Current GPS Location'
            })
          })

          notify('Ambulance location updated.', 'success')
          await loadData()
        } catch (error) {
          notify(error.message, 'error')
        }
      },
      () => notify('Unable to get the current GPS location.', 'error'),
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  // --------------------------------------------------
  // HOSPITAL STATUS AND BED CAPACITY
  // --------------------------------------------------

  const updateHospitalStatus = async (emergencyId, status) => {
    setLoading(true)

    try {
      await apiRequest(`/emergencies/${emergencyId}/hospital-status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      })

      notify(`Hospital status updated: ${status}`, 'success')
      await loadData()
    } catch (error) {
      notify(error.message, 'error')
    } finally {
      setLoading(false)
    }
  }

  const updateBedCapacity = async hospitalId => {
    const values = capacityValues[hospitalId]

    if (!values) {
      notify('Enter the bed capacity values first.', 'error')
      return
    }

    setCapacityLoading(true)

    try {
      await apiRequest(`/hospitals/${hospitalId}/capacity`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          total_beds: Number(values.total_beds),
          available_beds: Number(values.available_beds)
        })
      })

      notify('Hospital bed capacity updated successfully.', 'success')
      await loadData()
    } catch (error) {
      notify(error.message, 'error')
    } finally {
      setCapacityLoading(false)
    }
  }

  // --------------------------------------------------
  // FILTERED DATA FOR LOGGED-IN ROLES
  // --------------------------------------------------

  const activeAssignments = emergencies.filter(
    item => item.ambulance_id && item.status !== 'Completed'
  )

  const pendingEmergencies = emergencies.filter(
    item => !item.ambulance_id && item.status !== 'Completed'
  )

  const driverAssignments = emergencies.filter(
    item =>
      item.ambulance_id === user?.linked_id &&
      item.status !== 'Completed'
  )

  const hospitalAssignments = hospitalEmergencies.filter(
    item => item.hospital_id === user?.linked_id &&
      item.status !== 'Completed'
  )

  const availableCount = ambulances.filter(
    item => item.status === 'Available'
  ).length

  const assignedCount = ambulances.filter(
    item => item.status === 'Assigned'
  ).length

  const currentHospital = hospitals.find(
    item => item.id === user?.linked_id
  )

  // --------------------------------------------------
  // PUBLIC REPORTING VIEW
  // --------------------------------------------------

  const renderEmergencyForm = () => (
    <section className="content-section">
      <div className="section-heading">
        <h2>🚨 Public Emergency Reporting</h2>
        <p>Report an emergency and request ambulance assistance.</p>
      </div>

      <form className="emergency-form" onSubmit={submitEmergency}>
        <div className="form-grid">
          <div className="form-group">
            <label>Reporter Name *</label>
            <input
              name="reporter_name"
              value={form.reporter_name}
              onChange={updateForm}
              placeholder="Enter your name"
              required
            />
          </div>

          <div className="form-group">
            <label>Contact Number *</label>
            <input
              name="contact"
              type="tel"
              value={form.contact}
              onChange={updateForm}
              placeholder="Enter contact number"
              required
            />
          </div>

          <div className="form-group">
            <label>Emergency Type *</label>
            <select
              name="emergency_type"
              value={form.emergency_type}
              onChange={updateForm}
            >
              <option>Medical Emergency</option>
              <option>Road Accident</option>
              <option>Fire Emergency</option>
              <option>Cardiac Emergency</option>
              <option>Other Emergency</option>
            </select>
          </div>

          <div className="form-group">
            <label>Reported By *</label>
            <select
              name="reported_by"
              value={form.reported_by}
              onChange={updateForm}
            >
              <option>Victim</option>
              <option>Witness</option>
              <option>Family Member</option>
              <option>Other</option>
            </select>
          </div>

          <div className="form-group">
            <label>Patient Condition *</label>
            <select
              name="patient_condition"
              value={form.patient_condition}
              onChange={updateForm}
            >
              <option>Stable</option>
              <option>Serious</option>
              <option>Critical</option>
              <option>Unknown</option>
            </select>
          </div>

          <div className="form-group location-group">
            <label>Emergency Location *</label>
            <input
              name="location"
              value={form.location}
              onChange={event => {
                setForm(previous => ({
                  ...previous,
                  location: event.target.value,
                  latitude: null,
                  longitude: null
                }))
              }}
              placeholder="Enter address or latitude, longitude"
              required
            />
            <button
              type="button"
              className="secondary-button"
              onClick={getLocation}
            >
              📍 Use Current Location
            </button>
          </div>
        </div>

        <div className="form-group">
          <label>Emergency Description *</label>
          <textarea
            name="description"
            value={form.description}
            onChange={updateForm}
            placeholder="Describe the emergency..."
            rows="4"
            required
          />
        </div>

        <div className="form-group">
          <label>Upload Emergency Images (Optional, maximum 4)</label>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={event => {
              const files = Array.from(event.target.files || [])

              if (files.length > 4) {
                notify('You can upload a maximum of 4 images.', 'error')
                event.target.value = ''
                setImageFiles([])
              } else if (
                files.some(file => file.size > 5 * 1024 * 1024)
              ) {
                notify('Each image must be smaller than 5 MB.', 'error')
                event.target.value = ''
                setImageFiles([])
              } else {
                setImageFiles(files)
              }
            }}
          />
          <small>{imageFiles.length} image(s) selected</small>
        </div>

        <button
          type="submit"
          className="primary-button"
          disabled={loading}
        >
          {loading ? 'Submitting...' : '🚨 Submit Emergency'}
        </button>
      </form>
    </section>
  )

  // --------------------------------------------------
  // ADMIN AMBULANCE DASHBOARD
  // --------------------------------------------------
   
  const renderAdminAmbulance = () => (
    <div className="admin-dashboard-layout">

      {/* DASHBOARD SUMMARY */}
      <div className="dashboard-summary-grid">
        <div className="summary-card">
          <span>🚑</span>
          <div><h3>{ambulances.length}</h3><p>Total Ambulances</p></div>
        </div>
        <div className="summary-card">
          <span>🟢</span>
          <div><h3>{availableCount}</h3><p>Available</p></div>
        </div>
        <div className="summary-card">
          <span>🚨</span>
          <div><h3>{emergencies.length}</h3><p>Total Requests</p></div>
        </div>
        <div className="summary-card">
          <span>⏳</span>
          <div><h3>{pendingEmergencies.length}</h3><p>Pending</p></div>
        </div>
        <div className="summary-card">
          <span>🚦</span>
          <div><h3>{activeAssignments.length}</h3><p>Active Trips</p></div>
        </div>
      </div>

      {/* THREE-COLUMN DASHBOARD */}
      <div className="admin-three-columns">

        {/* LEFT: AMBULANCE AVAILABILITY */}
        <section className="admin-column">
          <div className="column-heading">
            <h3>🚑 Ambulances</h3>
            <span>{ambulances.length} Vehicles</span>
          </div>

          <div className="column-scroll">
            {ambulances.map(ambulance => (
              <div className="compact-ambulance-card" key={ambulance.id}>
                <div className="card-heading">
                  <strong>{ambulance.id}</strong>
                  <span className={`status-label ${
                    ambulance.status === 'Available' ? 'available-status' : ''
                  }`}>
                    {ambulance.status}
                  </span>
                </div>
                <p>📍 {ambulance.location || 'Location unavailable'}</p>
              </div>
            ))}
            {ambulances.length === 0 && <p>No ambulances available.</p>}
          </div>
        </section>

        {/* CENTRE: EMERGENCY REQUESTS AND ALLOCATION */}
        <section className="admin-column">
          <div className="column-heading">
            <h3>📋 Emergency Requests</h3>
            <span>{emergencies.length} Requests</span>
          </div>

          <div className="column-scroll">
            {emergencies.length === 0 && (
              <p>No emergency requests available.</p>
            )}

            {emergencies.map(emergency => {
              const recommendation = recommendations[emergency.id]

              return (
                <div className="compact-emergency-card" key={emergency.id}>
                  <div className="card-heading">
                    <h4>Emergency #{emergency.id}</h4>
                    <span className="status-label">{emergency.status}</span>
                  </div>

                  <p><strong>Reporter:</strong> {emergency.reporter_name}</p>
                  <p><strong>Type:</strong> {emergency.emergency_type}</p>
                  <p><strong>Condition:</strong> {emergency.patient_condition}</p>
                  <p><strong>Location:</strong> {emergency.location}</p>

                  {emergency.ambulance_id ? (
                    <>
                      <p><strong>Ambulance:</strong> {emergency.ambulance_id}</p>
                      <p><strong>Hospital:</strong> {emergency.hospital_name || emergency.hospital_id}</p>
                      <p><strong>Driver:</strong> {emergency.driver_status}</p>
                      <p><strong>Hospital:</strong> {emergency.hospital_status}</p>
                    </>
                  ) : emergency.status !== 'Completed' ? (
                    <>
                      <button
                        className="secondary-button"
                        disabled={loading}
                        onClick={() => getRecommendation(emergency.id)}
                      >
                        🔍 Find Recommendations
                      </button>

                      {recommendation && (
                        <div className="recommendation-panel">
                          <h4>Recommended Ambulance</h4>
                          {recommendation.recommended_ambulance && (
                            <p>
                              Suggested: <strong>{recommendation.recommended_ambulance.id}</strong>
                            </p>
                          )}

                          <select
                            value={selectedAmbulances[emergency.id] || ''}
                            onChange={event => setSelectedAmbulances(previous => ({
                              ...previous,
                              [emergency.id]: event.target.value
                            }))}
                          >
                            <option value="">Select Ambulance</option>
                            {(recommendation.ambulances || []).map(item => (
                              <option
                                key={item.id}
                                value={item.id}
                                disabled={item.status !== 'Available'}
                              >
                                {item.id} - {item.location}
                                {item.distance_km != null ? ` (${item.distance_km} km)` : ''}
                              </option>
                            ))}
                          </select>

                          <h4>Recommended Hospital</h4>
                          {recommendation.recommended_hospital && (
                            <p>
                              Suggested: <strong>{recommendation.recommended_hospital.name}</strong>
                            </p>
                          )}

                          <select
                            value={selectedHospitals[emergency.id] || ''}
                            onChange={event => setSelectedHospitals(previous => ({
                              ...previous,
                              [emergency.id]: event.target.value
                            }))}
                          >
                            <option value="">Select Hospital</option>
                            {(recommendation.hospitals || []).map(item => (
                              <option
                                key={item.id}
                                value={item.id}
                                disabled={Number(item.available_beds) <= 0}
                              >
                                {item.name} - {item.available_beds} beds available
                              </option>
                            ))}
                          </select>

                          <button
                            className="primary-button"
                            disabled={loading}
                            onClick={() => assignEmergency(emergency.id)}
                          >
                            Confirm Manual Assignment
                          </button>
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              )
            })}
          </div>
        </section>

        {/* RIGHT: DRIVER JOURNEY MONITORING */}
        <section className="admin-column">
          <div className="column-heading">
            <h3>🚑 Driver Monitoring</h3>
            <span>{activeAssignments.length} Active</span>
          </div>

          <div className="column-scroll">
            {activeAssignments.length === 0 && (
              <p>No active ambulance journeys.</p>
            )}

            {activeAssignments.map(emergency => (
              <div className="compact-emergency-card" key={emergency.id}>
                <div className="card-heading">
                  <h4>Journey #{emergency.id}</h4>
                  <span className="status-label">{emergency.driver_status}</span>
                </div>

                <p><strong>Ambulance:</strong> {emergency.ambulance_id}</p>
                <p><strong>Pickup:</strong> {emergency.location}</p>
                <p><strong>Hospital:</strong> {emergency.hospital_name || emergency.hospital_id}</p>
                <p><strong>Handover:</strong> {emergency.hospital_status}</p>

                <div className="form-group">
                  <label>Driver Journey Status</label>
                  <select
                    value={emergency.driver_status || ''}
                    disabled={loading}
                    onChange={event => updateDriverStatus(emergency.id, event.target.value)}
                  >
                    {DRIVER_STATUSES.map(status => (
                      <option
                        key={status}
                        value={status}
                        disabled={
                          status === 'Completed' &&
                          emergency.hospital_status !== 'Handover Completed'
                        }
                      >
                        {status}
                      </option>
                    ))}
                  </select>
                </div>

                {emergency.hospital_status !== 'Handover Completed' && (
                  <small>
                    Waiting for hospital handover before journey completion.
                  </small>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )


  // --------------------------------------------------
  // DRIVER DASHBOARD
  // --------------------------------------------------

  const renderDriverDashboard = () => (
    <section className="content-section">
      <div className="section-heading">
        <h2>🚑 Driver Dashboard</h2>
        <p>View your assigned ambulance journey and update its progress.</p>
      </div>

      <div className="dashboard-subsection">
        <h3>Driver Account: {user.linked_id}</h3>

        {driverAssignments.length === 0 && (
          <div className="empty-state">
            <p>No active emergency is assigned to your ambulance.</p>
          </div>
        )}

        {driverAssignments.map(emergency => (
          <div className="emergency-card" key={emergency.id}>
            <div className="card-heading">
              <h4>Emergency #{emergency.id}</h4>
              <span className="status-label">{emergency.driver_status}</span>
            </div>

            <p><strong>Emergency Type:</strong> {emergency.emergency_type}</p>
            <p><strong>Patient Condition:</strong> {emergency.patient_condition}</p>
            <p><strong>Pickup Location:</strong> {emergency.location}</p>
            <p><strong>Hospital:</strong> {emergency.hospital_name || emergency.hospital_id}</p>
            <p><strong>Hospital Status:</strong> {emergency.hospital_status}</p>

            <button
              className="secondary-button"
              onClick={() => updateDriverLocation(user.linked_id)}
            >
              📍 Update My Ambulance GPS Location
            </button>

            <div className="form-group">
              <label>Update Journey Progress</label>
              <select
                value={emergency.driver_status || ''}
                disabled={loading || emergency.status === 'Completed'}
                onChange={event => updateDriverStatus(emergency.id, event.target.value)}
              >
                <option value="" disabled>Select Journey Status</option>
                {DRIVER_STATUSES.map(status => (
                  <option
                    key={status}
                    value={status}
                    disabled={
                      status === 'Completed' &&
                      emergency.hospital_status !== 'Handover Completed'
                    }
                  >
                    {status === 'Completed' &&
                    emergency.hospital_status !== 'Handover Completed'
                      ? 'Completed (Waiting for Hospital Handover)'
                      : status}
                  </option>
                ))}
              </select>
            </div>

            {emergency.hospital_status !== 'Handover Completed' && (
              <p className="warning-message">
                The hospital must confirm patient handover before you can complete this journey.
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  )

  // --------------------------------------------------
  // HOSPITAL DASHBOARD
  // --------------------------------------------------

  const renderHospitalDashboard = () => (
    <section className="content-section">
      <div className="section-heading">
        <h2>🏥 Hospital Dashboard</h2>
        <p>View incoming ambulance notifications and update patient preparation and handover status.</p>
      </div>

      {currentHospital && (
        <div className="data-card">
          <h3>{currentHospital.name}</h3>
          <p>{currentHospital.address}</p>
          <p><strong>Specialization:</strong> {currentHospital.specialization}</p>
          <p><strong>Total Beds:</strong> {currentHospital.total_beds}</p>
          <p><strong>Available Beds:</strong> {currentHospital.available_beds}</p>
          <p><strong>Occupied Beds:</strong> {currentHospital.occupied_beds}</p>
        </div>
      )}

      <div className="dashboard-subsection">
        <h3>🛏️ Update Bed Capacity</h3>

        {currentHospital && (
          <div className="emergency-card">
            <div className="form-grid">
              <div className="form-group">
                <label>Total Beds</label>
                <input
                  type="number"
                  min="0"
                  value={
                    capacityValues[currentHospital.id]?.total_beds ??
                    currentHospital.total_beds
                  }
                  onChange={event => setCapacityValues(previous => ({
                    ...previous,
                    [currentHospital.id]: {
                      total_beds: event.target.value,
                      available_beds:
                        previous[currentHospital.id]?.available_beds ??
                        currentHospital.available_beds
                    }
                  }))}
                />
              </div>

              <div className="form-group">
                <label>Available Beds</label>
                <input
                  type="number"
                  min="0"
                  value={
                    capacityValues[currentHospital.id]?.available_beds ??
                    currentHospital.available_beds
                  }
                  onChange={event => setCapacityValues(previous => ({
                    ...previous,
                    [currentHospital.id]: {
                      total_beds:
                        previous[currentHospital.id]?.total_beds ??
                        currentHospital.total_beds,
                      available_beds: event.target.value
                    }
                  }))}
                />
              </div>
            </div>

            <button
              className="primary-button"
              disabled={capacityLoading}
              onClick={() => updateBedCapacity(currentHospital.id)}
            >
              {capacityLoading ? 'Updating...' : 'Update Bed Capacity'}
            </button>
          </div>
        )}
      </div>

      <div className="dashboard-subsection">
        <h3>📨 Incoming Ambulance Notifications</h3>

        {hospitalAssignments.length === 0 && (
          <div className="empty-state">
            <p>No active emergency notifications for this hospital.</p>
          </div>
        )}

        {hospitalAssignments.map(emergency => (
          <div className="emergency-card" key={emergency.id}>
            <div className="card-heading">
              <h4>Emergency #{emergency.id}</h4>
              <span className="status-label">{emergency.hospital_status}</span>
            </div>

            <p><strong>Ambulance:</strong> {emergency.ambulance_id}</p>
            <p><strong>Emergency Type:</strong> {emergency.emergency_type}</p>
            <p><strong>Patient Condition:</strong> {emergency.patient_condition}</p>
            <p><strong>Pickup Location:</strong> {emergency.location}</p>
            <p><strong>Driver Journey:</strong> {emergency.driver_status}</p>
            <p><strong>Bed Reserved:</strong> {emergency.bed_reserved ? 'Yes' : 'No'}</p>

            <div className="form-group">
              <label>Update Hospital Status</label>
              <select
                value={emergency.hospital_status || ''}
                disabled={loading}
                onChange={event => updateHospitalStatus(emergency.id, event.target.value)}
              >
                <option value="" disabled>Select Hospital Status</option>
                {HOSPITAL_STATUSES.map(status => (
                  <option
                    key={status}
                    value={status}
                    disabled={
                      status === 'Handover Completed' &&
                      emergency.driver_status !== 'Arrived at Hospital'
                    }
                  >
                    {status === 'Handover Completed' &&
                    emergency.driver_status !== 'Arrived at Hospital'
                      ? 'Handover Completed (Waiting for Driver Arrival)'
                      : status}
                  </option>
                ))}
              </select>
            </div>

            {emergency.driver_status !== 'Arrived at Hospital' && (
              <small>
                The driver must confirm arrival at the hospital before handover can be completed.
              </small>
            )}
          </div>
        ))}
      </div>
    </section>
  )

  // --------------------------------------------------
  // MAIN UI
  // --------------------------------------------------

  return (
    <div className="app-container">
      <header className="main-header">
        <div className="header-brand">
          <span className="brand-icon">🚑</span>
          <div>
            <h1>Smart Ambulance System</h1>
            <p>AI-Powered Navigation and Intelligent Traffic Coordination</p>
          </div>
        </div>

        <div className="header-tagline">
          Every Second Can Save a Life
        </div>
      </header>

      <nav className="main-navigation">
        <button
          className={`nav-button ${activeModule === 'emergency' ? 'active' : ''}`}
          onClick={() => {
            setActiveModule('emergency')
            setMessage('')
          }}
        >
          🚨 Public Emergency Reporting
        </button>

        {!user ? (
          <button
            className={`nav-button ${activeModule === 'login' ? 'active' : ''}`}
            onClick={() => {
              setActiveModule('login')
              setMessage('')
            }}
          >
            🔐 Login
          </button>
        ) : (
          <>
            <button
              className={`nav-button ${activeModule === 'dashboard' ? 'active' : ''}`}
              onClick={() => {
                setActiveModule('dashboard')
                setMessage('')
              }}
            >
              🖥️ {user.role.charAt(0).toUpperCase() + user.role.slice(1)} Dashboard
            </button>

            <button className="nav-button" onClick={logout}>
              Logout ({user.username})
            </button>
          </>
        )}
      </nav>

      <main className="main-content">
        {message && (
          <div className={`notification-message ${messageType}`}>
            <span>{message}</span>
            <button onClick={() => setMessage('')} aria-label="Dismiss message">
              ×
            </button>
          </div>
        )}

        {activeModule === 'emergency' && renderEmergencyForm()}

        {activeModule === 'login' && !user && (
          <section className="content-section">
            <div className="section-heading">
              <h2>🔐 System Login</h2>
              <p>Login with your assigned Admin, Driver or Hospital account.</p>
            </div>

            <form className="emergency-form" onSubmit={handleLogin}>
              <div className="form-group">
                <label>Username</label>
                <input
                  value={loginForm.username}
                  onChange={event => setLoginForm(previous => ({
                    ...previous,
                    username: event.target.value
                  }))}
                  placeholder="Enter username"
                  autoComplete="username"
                  required
                />
              </div>

              <div className="form-group">
                <label>Password</label>
                <input
                  type="password"
                  value={loginForm.password}
                  onChange={event => setLoginForm(previous => ({
                    ...previous,
                    password: event.target.value
                  }))}
                  placeholder="Enter password"
                  autoComplete="current-password"
                  required
                />
              </div>

              <button className="primary-button" type="submit" disabled={loading}>
                {loading ? 'Logging in...' : 'Login'}
              </button>

              <div className="dashboard-subsection">
                <h3>Demo Login Credentials</h3>
                <p>These are the demonstration accounts created by the backend.</p>

                <div className="data-grid">
                  {DEMO_CREDENTIALS.map(account => (
                    <div className="data-card" key={account.role}>
                      <h4>{account.role}</h4>
                      <p><strong>Username:</strong> {account.username}</p>
                      <p><strong>Password:</strong> {account.password}</p>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => setLoginForm({
                          username: account.username,
                          password: account.password
                        })}
                      >
                        Use {account.role} Account
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </form>
          </section>
        )}

        {activeModule === 'dashboard' && user?.role === 'admin' && (
          <section className="content-section">
            <div className="section-heading">
              <h2>🖥️ Admin Dashboard</h2>
              <p>Manage emergency allocation, ambulance journeys, traffic and hospitals.</p>
            </div>

            <div className="admin-tabs">
              <button
                className={`admin-tab ${adminTab === 'ambulance' ? 'active' : ''}`}
                onClick={() => setAdminTab('ambulance')}
              >
                🚑 Ambulance Management
              </button>

              <button
                className={`admin-tab ${adminTab === 'traffic' ? 'active' : ''}`}
                onClick={() => setAdminTab('traffic')}
              >
                🚦 Traffic Dashboard
              </button>

              <button
                className={`admin-tab ${adminTab === 'hospital' ? 'active' : ''}`}
                onClick={() => setAdminTab('hospital')}
              >
                🏥 Hospital Management
              </button>
            </div>

            {adminTab === 'ambulance' && renderAdminAmbulance()}

            {adminTab === 'traffic' && (
              <div className="admin-tab-content">
                <TrafficDashboard />
              </div>
            )}

            {adminTab === 'hospital' && (
              <div className="admin-tab-content">
                <HospitalManagement />
              </div>
            )}
          </section>
        )}

        {activeModule === 'dashboard' && user?.role === 'driver' &&
          renderDriverDashboard()}

        {activeModule === 'dashboard' && user?.role === 'hospital' &&
          renderHospitalDashboard()}

        {activeModule === 'dashboard' && user &&
          !['admin', 'driver', 'hospital'].includes(user.role) && (
            <section className="content-section">
              <h2>Unrecognized account role</h2>
              <p>Please contact the administrator.</p>
            </section>
          )}
      </main>

      <footer className="main-footer">
        <p>
          AI-Powered Smart Ambulance Navigation and Intelligent Traffic Coordination System
        </p>
        <p>Every Second Can Save a Life.</p>
      </footer>
    </div>
  )
}

export default App