import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/tauri'

interface Sale {
  id: string
  vehicle_number: string
  customer_name?: string
  product_id: string
  quantity_used: number
  sale_price: number
  created_at: string
}

function VehicleHistory() {
  const [vehicleNumber, setVehicleNumber] = useState('')
  const [sales, setSales] = useState<Sale[]>([])
  const [suggestions, setSuggestions] = useState<string[]>([])

  const handleSearch = () => {
    invoke<Sale[]>('get_vehicle_history', { vehicleNumber }).then(setSales)
  }

  useEffect(() => {
    const q = vehicleNumber.trim()
    if (q.length < 2) {
      setSuggestions([])
      if (q.length === 0) setSales([])
      return
    }

    const timer = setTimeout(() => {
      invoke<string[]>('get_vehicle_suggestions', { query: q, limit: 8 }).then(setSuggestions)
      invoke<Sale[]>('get_vehicle_history', { vehicleNumber: q }).then(setSales)
    }, 180)

    return () => clearTimeout(timer)
  }, [vehicleNumber])

  const chooseSuggestion = (value: string) => {
    setVehicleNumber(value)
    setSuggestions([])
    invoke<Sale[]>('get_vehicle_history', { vehicleNumber: value }).then(setSales)
  }

  return (
    <div className="grid">
      <div>
        <h1 className="page-title">Vehicle History</h1>
        <p className="page-subtitle">Track previous sales by vehicle in one place.</p>
      </div>
      <div className="card">
        <h3>Find Vehicle Records</h3>
        <div className="field-grid vehicle-search-grid">
          <div className="vehicle-search-wrap">
            <input className="input" placeholder="Vehicle Number" value={vehicleNumber} onChange={e => setVehicleNumber(e.target.value)} />
            {suggestions.length > 0 ? (
              <div className="suggestions-list">
                {suggestions.map((value) => (
                  <button key={value} className="suggestion-item" onClick={() => chooseSuggestion(value)}>
                    {value}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <button className="button" onClick={handleSearch}>Search</button>
        </div>
      </div>
      <div className="card">
        <h3>Search Results</h3>
        <ul className="list">
          {sales.map((s) => (
            <li key={s.id} className="list-item">
              <strong>{s.vehicle_number}</strong> - {s.created_at}
              <div className="muted" style={{ marginTop: '0.3rem' }}>
                {s.quantity_used} units, PKR {s.sale_price.toFixed(2)} ({s.customer_name || 'Walk-in'})
              </div>
            </li>
          ))}
          {sales.length === 0 ? <li className="list-item muted">No records yet.</li> : null}
        </ul>
      </div>
    </div>
  )
}

export default VehicleHistory