
function SignalLight({ color, label }) {
  const activeColors = {
    red: '#ef4444',
    yellow: '#facc15',
    green: '#22c55e',
  }

  return (
    <div style={{
      background: '#101b2d',
      padding: '12px',
      borderRadius: '14px',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: '9px',
      minWidth: '76px'
    }}>
      {['red', 'yellow', 'green'].map((light) => (
        <div
          key={light}
          style={{
            width: '25px',
            height: '25px',
            borderRadius: '50%',
            background:
              color === light
                ? activeColors[light]
                : '#39465a',
            boxShadow:
              color === light
                ? `0 0 14px ${activeColors[light]}`
                : 'none'
          }}
        />
      ))}
      <span style={{
        color: 'white',
        fontSize: '12px',
        marginTop: '5px'
      }}>
        {label}
      </span>
    </div>
  )
}

function TrafficSignal({ priorityActive = false }) {
  return (
    <section style={{
      background: '#17283f',
      padding: '24px',
      borderRadius: '16px',
      color: 'white',
      marginTop: '20px'
    }}>
      <h2>North-West Traffic Signal</h2>

      <p style={{ color: '#b8c5d6' }}>
        Simulated ambulance movement: North to West
      </p>

      <div style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        gap: '45px',
        margin: '25px 0'
      }}>
        <SignalLight
          label="North"
          color={priorityActive ? 'green' : 'red'}
        />

        <div style={{
          fontSize: '28px',
          color: '#13b8a6',
          fontWeight: 'bold'
        }}>
          ↙
        </div>

        <SignalLight
          label="West"
          color={priorityActive ? 'green' : 'red'}
        />
      </div>

      <p style={{
        color: priorityActive ? '#22c55e' : '#facc15',
        fontWeight: 'bold',
        textAlign: 'center'
      }}>
        {priorityActive
          ? 'Emergency priority request received'
          : 'Normal simulated signal state'}
      </p>
    </section>
  )
}

export default TrafficSignal
