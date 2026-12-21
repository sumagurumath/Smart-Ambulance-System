
import { useEffect, useState, useCallback } from 'react'

const API = 'http://127.0.0.1:8000'

const hospitalStatuses = [
  'Alert Received',
  'Acknowledged',
  'Preparation Started',
  'Ready for Arrival',
  'Patient Arrived',
  'Handover Completed',
  'Unavailable / Redirect Required'
]

const normalHospitalStatuses = hospitalStatuses.filter(
  status => status !== 'Unavailable / Redirect Required'
)

function HospitalManagement() {
  const [hospitals, setHospitals] = useState([])
  const [emergencies, setEmergencies] = useState([])
  const [ambulances, setAmbulances] = useState([])
  const [selectedHospital, setSelectedHospital] = useState('ALL')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')

  // LOAD HOSPITALS, EMERGENCIES AND AMBULANCES

  const loadHospitalData = useCallback(async () => {
    try {
      const [
        hospitalResponse,
        emergencyResponse,
        ambulanceResponse
      ] = await Promise.all([
        fetch(`${API}/hospitals`),
        fetch(`${API}/hospital-emergencies`),
        fetch(`${API}/ambulances`)
      ])

      if (
        !hospitalResponse.ok ||
        !emergencyResponse.ok ||
        !ambulanceResponse.ok
      ) {
        throw new Error('Unable to load hospital information')
      }

      const hospitalData = await hospitalResponse.json()
      const emergencyData = await emergencyResponse.json()
      const ambulanceData = await ambulanceResponse.json()

      setHospitals(hospitalData)
      setEmergencies(emergencyData)
      setAmbulances(ambulanceData)
    } catch (error) {
      console.error(error)
      setMessage('Unable to connect to hospital management backend.')
    }
  }, [])

  useEffect(() => {
    loadHospitalData()

    const timer = setInterval(loadHospitalData, 5000)

    return () => clearInterval(timer)
  }, [loadHospitalData])

  // FIND AMBULANCE INFORMATION

  const getAmbulance = ambulanceId => {
    return ambulances.find(
      ambulance =>
        String(ambulance.id) === String(ambulanceId) ||
        String(ambulance.ambulance_id) === String(ambulanceId)
    )
  }

  // UPDATE HOSPITAL STATUS

  const updateStatus = async (emergencyId, status) => {
    const emergency = emergencies.find(
      item => String(item.id) === String(emergencyId)
    )

    if (!emergency) {
      setMessage('Emergency information not found.')
      return
    }

    if (
      status === 'Patient Arrived' &&
      emergency.driver_status !== 'Arrived at Hospital'
    ) {
      setMessage(
        'The driver must confirm arrival at the hospital first.'
      )
      return
    }

    if (
      status === 'Patient Arrived' &&
      Number(emergency.bed_reserved) !== 1
    ) {
      setMessage(
        'A bed reservation is required before confirming patient arrival.'
      )
      return
    }

    if (
      status === 'Handover Completed' &&
      emergency.hospital_status !== 'Patient Arrived'
    ) {
      setMessage(
        'Patient Arrived must be confirmed before completing handover.'
      )
      return
    }

    setLoading(true)
    setMessage('')

    try {
      const response = await fetch(
        `${API}/emergencies/${emergencyId}/hospital-status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ status })
        }
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Status update failed')
      }

      if (status === 'Handover Completed') {
        setMessage(
          '✓ Hospital handover completed! Emergency completed and ambulance released successfully.'
        )
      } else {
        setMessage(`Hospital status updated: ${status}`)
      }

      await loadHospitalData()
    } catch (error) {
      setMessage(error.message)
    } finally {
      setLoading(false)
    }
  }

  // FILTER EMERGENCIES

  const filteredEmergencies =
    selectedHospital === 'ALL'
      ? emergencies
      : emergencies.filter(
          emergency =>
            String(emergency.hospital_id) === String(selectedHospital)
        )

  // GET HOSPITAL NAME

  const getHospitalName = id => {
    const hospital = hospitals.find(
      item => String(item.id) === String(id)
    )

    return hospital
      ? hospital.name
      : 'Hospital information unavailable'
  }

  // COUNTS

  const activeCount = filteredEmergencies.filter(
    item =>
      item.hospital_status !== 'Handover Completed' &&
      item.hospital_status !== 'Unavailable / Redirect Required'
  ).length

  const completedCount = filteredEmergencies.filter(
    item => item.hospital_status === 'Handover Completed'
  ).length

  const ambulanceAvailableCount = filteredEmergencies.filter(
    item => {
      const ambulance = getAmbulance(item.ambulance_id)
      return (
        item.status === 'Completed' &&
        ambulance?.status === 'Available'
      )
    }
  ).length

  const totalBeds = hospitals.reduce(
    (sum, hospital) => sum + Number(hospital.total_beds || 0),
    0
  )

  const availableBeds = hospitals.reduce(
    (sum, hospital) => sum + Number(hospital.available_beds || 0),
    0
  )

  const occupiedBeds = hospitals.reduce(
    (sum, hospital) => sum + Number(hospital.occupied_beds || 0),
    0
  )

  // FIND NEXT VALID STATUS

  const getNextHospitalStatus = emergency => {
    const currentStatus =
      emergency.hospital_status || 'Alert Received'

    const currentIndex = normalHospitalStatuses.indexOf(currentStatus)

    if (
      currentIndex === -1 ||
      currentIndex >= normalHospitalStatuses.length - 1
    ) {
      return null
    }

    return normalHospitalStatuses[currentIndex + 1]
  }

  // STATUS DROPDOWN

  const renderStatusDropdown = emergency => {
    const currentStatus =
      emergency.hospital_status || 'Alert Received'

    const nextStatus = getNextHospitalStatus(emergency)

    const isTerminalStatus =
      currentStatus === 'Handover Completed' ||
      currentStatus === 'Unavailable / Redirect Required'

    return (
      <div className="form-group hospital-status-control">
        <label>Update Hospital Response</label>

        <select
          value={currentStatus}
          disabled={loading || isTerminalStatus}
          onChange={event =>
            updateStatus(emergency.id, event.target.value)
          }
        >
          {hospitalStatuses.map(status => {
            const isRedirect =
              status === 'Unavailable / Redirect Required'

            const isNextStatus =
              status === nextStatus

            const driverArrived =
              emergency.driver_status === 'Arrived at Hospital'

            const bedReserved =
              Number(emergency.bed_reserved) === 1

            const conditionsSatisfied =
              status !== 'Patient Arrived' ||
              (driverArrived && bedReserved)

            const canSelect =
              (isNextStatus && conditionsSatisfied) ||
              isRedirect

            return (
              <option
                key={status}
                value={status}
                disabled={!canSelect && status !== currentStatus}
              >
                {status}
              </option>
            )
          })}
        </select>

        {!isTerminalStatus && (
          <small>
            {nextStatus
              ? `Next available status: ${nextStatus}`
              : 'Hospital workflow completed.'}
          </small>
        )}

        {currentStatus === 'Ready for Arrival' &&
          emergency.driver_status !== 'Arrived at Hospital' && (
            <small>
              Patient Arrived will become available after the driver
              confirms arrival at the hospital.
            </small>
          )}

        {currentStatus === 'Ready for Arrival' &&
          emergency.driver_status === 'Arrived at Hospital' &&
          !Number(emergency.bed_reserved) && (
            <small>
              A bed reservation is required before confirming patient arrival.
            </small>
          )}

        {currentStatus === 'Unavailable / Redirect Required' && (
          <small>
            This hospital has been marked unavailable. Admin should
            arrange an alternative hospital.
          </small>
        )}
      </div>
    )
  }

  return (
    <div className="hospital-management">

      <style>{`
        .hospital-management {
          width: 100%;
          max-width: 100%;
          min-width: 0;
          padding: 12px;
          box-sizing: border-box;
          color: #382b4b;
        }

        .hospital-management * {
          box-sizing: border-box;
        }

        .hospital-management .hospital-summary-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
          margin: 18px 0;
        }

        .hospital-management .hospital-bed-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
        }

        .hospital-management .hospital-stat-card {
          min-width: 0;
          padding: 16px;
          border-radius: 12px;
          background: #fffaf2;
          border: 1px solid #e5d8c9;
          box-shadow: 0 3px 9px rgba(55, 35, 75, 0.07);
        }

        .hospital-management .hospital-stat-card h3 {
          color: #704c94;
          font-size: 25px;
          margin: 0 0 6px;
        }

        .hospital-management .hospital-stat-card p {
          color: #665b70;
          font-size: 13px;
          font-weight: 600;
          margin: 0;
        }

        .hospital-management .hospital-bed-overview {
          margin: 20px 0;
        }

        .hospital-management .hospital-bed-overview > h3 {
          margin-bottom: 12px;
          color: #563875;
        }

        .hospital-management .hospital-two-column-layout {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
          gap: 16px;
          align-items: start;
          width: 100%;
          margin-top: 22px;
        }

        .hospital-management .hospital-panel {
          min-width: 0;
          width: 100%;
          padding: 15px;
          border-radius: 13px;
          background: #fdf9f2;
          border: 1px solid #e5d8c9;
          box-shadow: 0 3px 10px rgba(55, 35, 75, 0.06);
        }

        .hospital-management .hospital-panel > h3 {
          color: #563875;
          font-size: 17px;
          margin: 0 0 15px;
          padding-bottom: 10px;
          border-bottom: 2px solid #e9dff0;
        }

        .hospital-management .hospital-cards-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }

        .hospital-management .hospital-info-card {
          min-width: 0;
          padding: 13px;
          background: #fff;
          border: 1px solid #e4d8ea;
          border-left: 4px solid #8060a5;
          border-radius: 10px;
          overflow-wrap: anywhere;
        }

        .hospital-management .hospital-info-card h4 {
          color: #624080;
          font-size: 15px;
          margin: 0 0 10px;
        }

        .hospital-management .hospital-info-card p {
          font-size: 12px;
          line-height: 1.5;
          color: #51465c;
          margin: 6px 0;
        }

        .hospital-management .hospital-bed-details {
          background: #f1eaf6;
          border-radius: 8px;
          padding: 8px;
          margin-top: 10px;
        }

        .hospital-management .hospital-bed-details p {
          margin: 5px 0;
        }

        .hospital-management .hospital-notifications-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }

        .hospital-management .hospital-notification-card {
          min-width: 0;
          padding: 12px;
          background: #fff;
          border: 1px solid #dfd2e9;
          border-left: 4px solid #8060a5;
          border-radius: 10px;
          overflow-wrap: anywhere;
        }

        .hospital-management .hospital-notification-card .card-heading {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 7px;
          margin-bottom: 10px;
        }

        .hospital-management .hospital-notification-card .card-heading h3 {
          font-size: 15px;
          color: #563875;
          margin: 0;
        }

        .hospital-management .hospital-notification-card p {
          font-size: 12px;
          line-height: 1.5;
          color: #51465c;
          margin: 7px 0;
        }

        .hospital-management .status-label {
          display: inline-block;
          max-width: 100%;
          padding: 5px 8px;
          border-radius: 20px;
          background: #eee5f5;
          color: #65418b;
          font-size: 11px;
          font-weight: 700;
          overflow-wrap: anywhere;
        }

        .hospital-management .hospital-filter {
          margin-bottom: 14px;
        }

        .hospital-management .hospital-filter label,
        .hospital-management .hospital-status-control label {
          display: block;
          color: #563875;
          font-size: 12px;
          font-weight: 700;
          margin-bottom: 6px;
        }

        .hospital-management .hospital-filter select,
        .hospital-management .hospital-status-control select {
          width: 100%;
          min-width: 0;
          min-height: 38px;
          padding: 7px;
          border: 1px solid #cbb9dc;
          border-radius: 8px;
          background: #fff;
          color: #382b4b;
          font-size: 12px;
        }

        .hospital-management .hospital-status-control {
          margin-top: 12px;
        }

        .hospital-management .hospital-status-control small {
          display: block;
          color: #806c8f;
          font-size: 11px;
          line-height: 1.4;
          margin-top: 6px;
        }

        .hospital-management .empty-state {
          padding: 18px 10px;
          text-align: center;
          background: #fff;
          border-radius: 9px;
        }

        .hospital-management .empty-state h3 {
          font-size: 15px;
          color: #65418b;
        }

        .hospital-management .empty-state p {
          font-size: 12px;
          color: #665b70;
        }

        .hospital-management .hospital-refresh {
          margin-top: 18px;
          text-align: right;
        }

        .hospital-management .success-message {
          color: #237344 !important;
          font-weight: 700;
        }

        .hospital-management .warning-message {
          color: #a15d20 !important;
          font-weight: 700;
        }

        .hospital-management .available-message {
          margin-top: 10px;
          padding: 12px;
          border-radius: 8px;
          background: #e5f6e9;
          color: #237344;
          font-size: 13px;
          font-weight: 700;
          line-height: 1.8;
          border: 1px solid #b8e2c2;
        }

        .hospital-management .notification-message {
          margin: 12px 0;
          padding: 11px;
          border-radius: 8px;
          overflow-wrap: anywhere;
        }

        @media (max-width: 1100px) {
          .hospital-management .hospital-two-column-layout {
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 700px) {
          .hospital-management .hospital-summary-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .hospital-management .hospital-bed-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .hospital-management .hospital-cards-grid,
          .hospital-management .hospital-notifications-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      {/* DASHBOARD HEADING */}

      <div className="section-heading">
        <h2>🏥 Hospital Management Dashboard</h2>
        <p>
          Receive emergency notifications, monitor bed availability
          and coordinate hospital preparation and patient handover.
        </p>
      </div>

      {/* NOTIFICATION MESSAGE */}

      {message && (
        <div className="notification-message">
          {message}
          <button onClick={() => setMessage('')}>×</button>
        </div>
      )}

      {/* DASHBOARD SUMMARY */}

      <div className="hospital-summary-grid">

        <div className="hospital-stat-card">
          <h3>{hospitals.length}</h3>
          <p>Registered Hospitals</p>
        </div>

        <div className="hospital-stat-card">
          <h3>{filteredEmergencies.length}</h3>
          <p>Total Notifications</p>
        </div>

        <div className="hospital-stat-card">
          <h3>{activeCount}</h3>
          <p>Active Emergencies</p>
        </div>

        <div className="hospital-stat-card">
          <h3>{completedCount}</h3>
          <p>Handover Completed</p>
        </div>

      </div>

      {/* AMBULANCE AVAILABILITY SUMMARY */}

      <div className="hospital-summary-grid">

        <div className="hospital-stat-card">
          <h3>{ambulances.length}</h3>
          <p>Total Ambulances</p>
        </div>

        <div className="hospital-stat-card">
          <h3>
            {ambulances.filter(
              ambulance => ambulance.status === 'Available'
            ).length}
          </h3>
          <p>Available Ambulances</p>
        </div>

        <div className="hospital-stat-card">
          <h3>
            {ambulances.filter(
              ambulance => ambulance.status === 'Assigned'
            ).length}
          </h3>
          <p>Assigned Ambulances</p>
        </div>

        <div className="hospital-stat-card">
          <h3>{ambulanceAvailableCount}</h3>
          <p>Completed Emergencies with Available Ambulance</p>
        </div>

      </div>

      {/* BED AVAILABILITY */}

      <div className="hospital-bed-overview">
        <h3>🛏️ Hospital Bed Availability Overview</h3>

        <div className="hospital-bed-grid">

          <div className="hospital-stat-card">
            <h3>{totalBeds}</h3>
            <p>Total Beds</p>
          </div>

          <div className="hospital-stat-card">
            <h3>{availableBeds}</h3>
            <p>Available Beds</p>
          </div>

          <div className="hospital-stat-card">
            <h3>{occupiedBeds}</h3>
            <p>Occupied Beds</p>
          </div>

        </div>
      </div>

      {/* MAIN TWO-COLUMN LAYOUT */}

      <div className="hospital-two-column-layout">

        {/* REGISTERED HOSPITALS */}

        <div className="hospital-panel">

          <h3>🏥 Registered Hospitals and Capacity</h3>

          <div className="hospital-cards-grid">

            {hospitals.length === 0 ? (
              <div className="empty-state">
                <p>No registered hospitals available.</p>
              </div>
            ) : (
              hospitals.map(hospital => (
                <div
                  className="data-card hospital-info-card"
                  key={hospital.id}
                >

                  <h4>{hospital.name}</h4>

                  <p>
                    <strong>ID:</strong> {hospital.id}
                  </p>

                  <p>
                    <strong>Address:</strong> {hospital.address}
                  </p>

                  <p>
                    <strong>Specialization:</strong>{' '}
                    {hospital.specialization || 'General'}
                  </p>

                  <div className="hospital-bed-details">

                    <p>
                      <strong>Total Beds:</strong>{' '}
                      {hospital.total_beds ?? 'N/A'}
                    </p>

                    <p>
                      <strong>Available:</strong>{' '}
                      {hospital.available_beds ?? 'N/A'}
                    </p>

                    <p>
                      <strong>Occupied:</strong>{' '}
                      {hospital.occupied_beds ?? 'N/A'}
                    </p>

                  </div>

                  {hospital.latitude != null &&
                    hospital.longitude != null && (
                      <p>
                        <strong>Coordinates:</strong>{' '}
                        {hospital.latitude}, {hospital.longitude}
                      </p>
                    )}

                </div>
              ))
            )}

          </div>

        </div>

        {/* EMERGENCY NOTIFICATIONS */}

        <div className="hospital-panel">

          <h3>🔔 Emergency Notifications</h3>

          <div className="form-group hospital-filter">

            <label>Filter by Hospital</label>

            <select
              value={selectedHospital}
              onChange={event =>
                setSelectedHospital(event.target.value)
              }
            >
              <option value="ALL">All Hospitals</option>

              {hospitals.map(hospital => (
                <option key={hospital.id} value={hospital.id}>
                  {hospital.name}
                </option>
              ))}

            </select>

          </div>

          {filteredEmergencies.length === 0 ? (

            <div className="empty-state">
              <h3>No Emergency Notifications</h3>
              <p>
                Assigned hospital emergency notifications will appear here.
              </p>
            </div>

          ) : (

            <div className="hospital-notifications-grid">

              {filteredEmergencies.map(emergency => {

                const ambulance = getAmbulance(emergency.ambulance_id)

                const handoverCompleted =
                  emergency.hospital_status === 'Handover Completed'

                const emergencyCompleted =
                  emergency.driver_status === 'Completed' &&
                  emergency.status === 'Completed'

                const ambulanceIsAvailable =
                  ambulance?.status === 'Available'

                return (

                  <div
                    className="emergency-card hospital-notification-card"
                    key={emergency.id}
                  >

                    <div className="card-heading">

                      <h3>Emergency #{emergency.id}</h3>

                      <span className="status-label">
                        {emergency.hospital_status || 'Alert Received'}
                      </span>

                    </div>

                    <p>
                      <strong>Hospital:</strong>{' '}
                      {emergency.hospital_name ||
                        getHospitalName(emergency.hospital_id)}
                    </p>

                    <p>
                      <strong>Ambulance:</strong>{' '}
                      {emergency.ambulance_id || 'Not assigned'}
                    </p>

                    <p>
                      <strong>Emergency:</strong>{' '}
                      {emergency.emergency_type}
                    </p>

                    <p>
                      <strong>Condition:</strong>{' '}
                      {emergency.patient_condition}
                    </p>

                    <p>
                      <strong>Pickup:</strong>{' '}
                      {emergency.location}
                    </p>

                    <p>
                      <strong>Contact:</strong>{' '}
                      {emergency.contact}
                    </p>

                    <p>
                      <strong>Driver Status:</strong>{' '}
                      {emergency.driver_status || 'Not started'}
                    </p>

                    <p>
                      <strong>Emergency Status:</strong>{' '}
                      {emergency.status}
                    </p>

                    <p>
                      <strong>Bed Status:</strong>{' '}
                      {emergency.bed_occupied
                        ? 'Occupied'
                        : emergency.bed_reserved
                          ? 'Reserved'
                          : 'Not reserved'}
                    </p>

                    <p>
                      <strong>Ambulance Status:</strong>{' '}
                      {ambulance?.status || 'Not available'}
                    </p>

                    {/* HOSPITAL STATUS DROPDOWN */}

                    {renderStatusDropdown(emergency)}

                    {/* AUTOMATIC HANDOVER AND COMPLETION */}

                    {handoverCompleted && emergencyCompleted && (
                      <div className="available-message">
                        ✓ HOSPITAL HANDOVER COMPLETED
                        <br />
                        ✓ EMERGENCY COMPLETED
                        <br />
                        ✓ DRIVER JOURNEY COMPLETED
                        <br />

                        {ambulanceIsAvailable ? (
                          <>
                            ✓ AMBULANCE AVAILABLE
                            <br />
                            The ambulance is now free for the next emergency.
                          </>
                        ) : (
                          <>
                            Updating ambulance availability...
                          </>
                        )}

                        <br />
                        ✓ HOSPITAL BED REMAINS OCCUPIED
                        <br />
                        Bed availability will update after the separate
                        bed-release process.
                      </div>
                    )}

                    {handoverCompleted && !emergencyCompleted && (
                      <div className="waiting-message">
                        Handover recorded. Please refresh the information
                        to verify completion status.
                      </div>
                    )}

                    {handoverCompleted &&
                      emergencyCompleted &&
                      !ambulanceIsAvailable && (
                        <div className="waiting-message">
                          Emergency completed. Checking ambulance availability.
                        </div>
                      )}

                    {emergency.hospital_status ===
                      'Unavailable / Redirect Required' && (
                      <p className="warning-message">
                        Hospital unavailable. Admin should arrange an alternative.
                      </p>
                    )}

                  </div>

                )
              })}

            </div>

          )}

        </div>

      </div>

      {/* REFRESH BUTTON */}

      <div className="hospital-refresh">

        <button
          className="secondary-button"
          onClick={loadHospitalData}
          disabled={loading}
        >
          ↻ Refresh Hospital Information
        </button>

      </div>

    </div>
  )
}

export default HospitalManagement
