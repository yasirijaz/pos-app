import { useState, useEffect } from 'react'
import { invoke } from '@tauri-apps/api/tauri'

interface Product {
  id: string
  name: string
  quantity: number
}

interface DashboardData {
  total_sales: number
  low_stock: Product[]
}

interface Sale {
  id: string
  vehicle_number: string
  product_name?: string
  sale_price: number
  quantity_used: number
  created_at: string
}

function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [sales, setSales] = useState<Sale[]>([])
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  useEffect(() => {
    Promise.all([
      invoke<DashboardData>('get_dashboard_data'),
      invoke<Sale[]>('list_sales', { limit: 500 }),
    ]).then(([dashboardData, salesData]) => {
      setData(dashboardData)
      setSales(salesData)
    })
  }, [])

  if (!data) return <div className="card">Loading dashboard...</div>

  const inDateRange = (sale: Sale) => {
    const saleDate = new Date(sale.created_at)
    if (Number.isNaN(saleDate.getTime())) return false
    if (startDate) {
      const start = new Date(`${startDate}T00:00:00`)
      if (saleDate < start) return false
    }
    if (endDate) {
      const end = new Date(`${endDate}T23:59:59`)
      if (saleDate > end) return false
    }
    return true
  }

  const filteredSales = sales.filter(inDateRange)
  const totalTransactions = filteredSales.length
  const totalSalesValue = filteredSales.reduce((sum, sale) => sum + sale.sale_price * sale.quantity_used, 0)
  const now = new Date()
  const monthSales = sales
    .filter((sale) => {
      const d = new Date(sale.created_at)
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
    })
    .reduce((sum, sale) => sum + sale.sale_price * sale.quantity_used, 0)
  const lastOilChange = filteredSales.find((sale) => (sale.product_name || '').toLowerCase().includes('oil'))
  const lastOilChangeText = lastOilChange
    ? `${lastOilChange.vehicle_number} - ${new Date(lastOilChange.created_at).toLocaleString()}`
    : 'No oil-change record found yet'

  return (
    <div className="grid dashboard-sample">
      <div>
        <h1 className="page-title">Dashboard</h1>
        <p className="page-subtitle">Live activity for fuel replacement operations.</p>
      </div>

      <div className="card">
        <div className="card-header-row">
          <h3>Date Range Filter</h3>
          {(startDate || endDate) ? (
            <button
              className="button secondary"
              style={{ width: 'auto' }}
              onClick={() => {
                setStartDate('')
                setEndDate('')
              }}
            >
              Clear Filter
            </button>
          ) : null}
        </div>
        <div className="field-grid">
          <div className="form-field">
            <label className="form-label">Start Date</label>
            <input className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="form-field">
            <label className="form-label">End Date</label>
            <input className="input" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="dashboard-activity-grid">
        <div className="activity-mini-card">
          <div className="kpi-label">Total Sales Today</div>
          <div className="activity-mini-value">{data.total_sales}</div>
        </div>
        <div className="activity-mini-card">
          <div className="kpi-label">Total Transactions (Selected Range)</div>
          <div className="activity-mini-value">{totalTransactions}</div>
        </div>
        <div className="activity-mini-card">
          <div className="kpi-label">Sales Value (Selected Range)</div>
          <div className="activity-mini-value">PKR {totalSalesValue.toFixed(0)}</div>
        </div>
        <div className="activity-mini-card">
          <div className="kpi-label">Total Month Sales</div>
          <div className="activity-mini-value">PKR {monthSales.toFixed(0)}</div>
        </div>
        <div className="activity-mini-card">
          <div className="kpi-label">Low Stock Products</div>
          <div className="activity-mini-value">{data.low_stock.length}</div>
        </div>
      </div>

      <div className="dashboard-main-grid">
        <div className="card vehicle-highlight">
          <div className="vehicle-title">Last Car Oil Change</div>
          <div className="vehicle-value">{lastOilChangeText}</div>
          <div className="vehicle-visual">FUEL REPLACEMENT</div>
        </div>

        <div className="card">
          <h3>Low Stock Products</h3>
          <ul className="list">
            {data.low_stock.length === 0 ? (
              <li className="list-item muted">All products are sufficiently stocked.</li>
            ) : (
              data.low_stock.map((p) => (
                <li key={p.id} className="list-item">
                  <strong>{p.name}</strong> - Qty {p.quantity}
                  <div style={{ marginTop: '0.35rem' }}>
                    <span className="pill danger">Restock needed</span>
                  </div>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>
    </div>
  )
}

export default Dashboard