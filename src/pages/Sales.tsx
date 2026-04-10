import { useEffect, useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/tauri'

interface SaleWithProduct {
  id: string
  vehicle_number: string
  customer_name?: string
  product_id: string
  product_name?: string
  quantity_used: number
  sale_price: number
  created_at: string
}

interface ProductOption {
  id: string
  name: string
  sale_price: number
}

const formatDateTime = (value: string) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function Sales() {
  const [sales, setSales] = useState<SaleWithProduct[]>([])
  const [products, setProducts] = useState<ProductOption[]>([])
  const [search, setSearch] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showInvoiceModal, setShowInvoiceModal] = useState(false)
  const [editingSaleId, setEditingSaleId] = useState<string | null>(null)
  const [showSaleForm, setShowSaleForm] = useState(false)
  const [saleMessage, setSaleMessage] = useState('')
  const [saleForm, setSaleForm] = useState({
    vehicle_number: '',
    customer_name: '',
    product_id: '',
    quantity_used: 1,
    sale_price: 0,
  })

  useEffect(() => {
    loadSales()
    invoke<ProductOption[]>('list_products').then(setProducts)
  }, [])

  const loadSales = () => {
    invoke<SaleWithProduct[]>('list_sales', { limit: 300 }).then(setSales)
  }

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return sales.filter((sale) => {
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

      if (!query) return true
      return (
        sale.vehicle_number.toLowerCase().includes(query) ||
        (sale.customer_name || '').toLowerCase().includes(query) ||
        (sale.product_name || '').toLowerCase().includes(query)
      )
    })
  }, [sales, search, startDate, endDate])

  const totalValue = filtered.reduce((sum, sale) => sum + sale.sale_price * sale.quantity_used, 0)
  const selectedSale = filtered.find((sale) => sale.id === selectedId) || filtered[0]
  const selectedVehicleSales = selectedSale
    ? filtered.filter((sale) => sale.vehicle_number === selectedSale.vehicle_number)
    : []
  const invoiceTotal = selectedVehicleSales.reduce((sum, sale) => sum + sale.sale_price * sale.quantity_used, 0)
  const invoiceQty = selectedVehicleSales.reduce((sum, sale) => sum + sale.quantity_used, 0)

  const openAddSalePanel = () => {
    setEditingSaleId(null)
    setSaleMessage('')
    setSaleForm({
      vehicle_number: '',
      customer_name: '',
      product_id: '',
      quantity_used: 1,
      sale_price: 0,
    })
    setShowSaleForm(true)
  }

  const openEditSalePanel = (sale: SaleWithProduct) => {
    setEditingSaleId(sale.id)
    setSaleMessage('')
    setSaleForm({
      vehicle_number: sale.vehicle_number,
      customer_name: sale.customer_name || '',
      product_id: sale.product_id,
      quantity_used: sale.quantity_used,
      sale_price: sale.sale_price,
    })
    setShowSaleForm(true)
  }

  const handleSaleProductChange = (productId: string) => {
    const selectedProduct = products.find((product) => product.id === productId)
    setSaleForm({
      ...saleForm,
      product_id: productId,
      sale_price: selectedProduct ? selectedProduct.sale_price : 0,
    })
  }

  const handleCreateSale = () => {
    invoke<string>('create_sale', {
      vehicleNumber: saleForm.vehicle_number,
      customerName: saleForm.customer_name || null,
      productId: saleForm.product_id,
      quantityUsed: saleForm.quantity_used,
      salePrice: saleForm.sale_price,
    })
      .then(() => {
        setSaleMessage('Sale created successfully.')
        setShowSaleForm(false)
        loadSales()
      })
      .catch((error) => {
        setSaleMessage(String(error))
      })
  }

  const handleUpdateSale = () => {
    if (!editingSaleId) return
    invoke('update_sale', {
      id: editingSaleId,
      vehicleNumber: saleForm.vehicle_number,
      customerName: saleForm.customer_name || null,
      productId: saleForm.product_id,
      quantityUsed: saleForm.quantity_used,
      salePrice: saleForm.sale_price,
    })
      .then(() => {
        setSaleMessage('Sale updated successfully.')
        setShowSaleForm(false)
        setEditingSaleId(null)
        loadSales()
      })
      .catch((error) => setSaleMessage(String(error)))
  }

  const openInvoiceModal = (saleId: string) => {
    setSelectedId(saleId)
    setShowInvoiceModal(true)
  }

  const handlePrintInvoice = () => {
    window.print()
  }

  return (
    <div className="grid">
      <div>
        <h1 className="page-title">Sales</h1>
        <p className="page-subtitle">Professional sales list with invoice style preview.</p>
      </div>

      <div className="grid grid-2 sales-kpis">
        <div className="card kpi">
          <span className="kpi-label">Transactions</span>
          <span className="kpi-value">{filtered.length}</span>
        </div>
        <div className="card kpi">
          <span className="kpi-label">Sales Value</span>
          <span className="kpi-value">PKR {totalValue.toFixed(2)}</span>
        </div>
      </div>

      <div className="card">
        <div className="card-header-row">
          <h3>Search & Filter Sales</h3>
          {(startDate || endDate || search) ? (
            <button
              className="button secondary"
              style={{ width: 'auto' }}
              onClick={() => {
                setSearch('')
                setStartDate('')
                setEndDate('')
              }}
            >
              Clear
            </button>
          ) : null}
        </div>
        <div className="field-grid">
          <div className="form-field">
            <label className="form-label">Search</label>
            <input
              className="input"
              placeholder="By vehicle, customer, or product"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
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

      {saleMessage ? <p className="pill info">{saleMessage}</p> : null}

      <div className={showSaleForm ? 'split-layout' : 'split-layout split-single'}>
        <div className="grid">
          <div className="card">
            <div className="card-header-row">
              <h3>Recent Sales</h3>
              <button className="button" style={{ width: 'auto' }} onClick={openAddSalePanel}>Add Sale</button>
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Vehicle</th>
                  <th>Customer</th>
                  <th>Product</th>
                  <th>Qty</th>
                  <th>Unit Price</th>
                  <th>Total</th>
                  <th></th>
                  <th>Invoice</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((sale) => (
                  <tr
                    key={sale.id}
                    className={selectedSale?.id === sale.id ? 'row-selected' : ''}
                  >
                    <td>{formatDateTime(sale.created_at)}</td>
                    <td>{sale.vehicle_number}</td>
                    <td>{sale.customer_name || 'Walk-in'}</td>
                    <td>{sale.product_name || sale.product_id}</td>
                    <td>{sale.quantity_used}</td>
                    <td>PKR {sale.sale_price.toFixed(2)}</td>
                    <td>PKR {(sale.sale_price * sale.quantity_used).toFixed(2)}</td>
                    <td>
                      <button className="button secondary" onClick={() => openEditSalePanel(sale)}>Edit</button>
                    </td>
                    <td>
                      <button className="button secondary" onClick={() => openInvoiceModal(sale.id)}>View Invoice</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filtered.length === 0 ? <p className="muted">No sales found for this filter.</p> : null}
          </div>
        </div>

        {showSaleForm ? (
          <div className="card side-form">
            <div className="card-header-row">
              <h3>{editingSaleId ? 'Edit Sale' : 'Add Sale'}</h3>
              <button className="button secondary" style={{ width: 'auto' }} onClick={() => setShowSaleForm(false)}>Close</button>
            </div>
            <div className="field-grid">
              <div className="form-field">
                <label className="form-label">Vehicle Number</label>
                <input
                  className="input"
                  placeholder="e.g. LEA-1234"
                  value={saleForm.vehicle_number}
                  onChange={(e) => setSaleForm({...saleForm, vehicle_number: e.target.value})}
                />
              </div>
              <div className="form-field">
                <label className="form-label">Customer Name</label>
                <input
                  className="input"
                  placeholder="Optional"
                  value={saleForm.customer_name}
                  onChange={(e) => setSaleForm({...saleForm, customer_name: e.target.value})}
                />
              </div>
              <div className="form-field">
                <label className="form-label">Product</label>
                <select
                  className="select"
                  value={saleForm.product_id}
                  onChange={(e) => handleSaleProductChange(e.target.value)}
                >
                  <option value="">Select Product</option>
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>{product.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label className="form-label">Quantity</label>
                <input
                  className="input"
                  type="number"
                  placeholder="1"
                  value={saleForm.quantity_used}
                  onChange={(e) => setSaleForm({...saleForm, quantity_used: parseInt(e.target.value) || 1})}
                />
              </div>
              <div className="form-field">
                <label className="form-label">Unit Sale Price (PKR)</label>
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={saleForm.sale_price}
                  onChange={(e) => setSaleForm({...saleForm, sale_price: parseFloat(e.target.value) || 0})}
                />
              </div>
            </div>
            <div style={{ marginTop: '0.8rem' }}>
              {editingSaleId ? (
                <button className="button" onClick={handleUpdateSale}>Update Sale</button>
              ) : (
                <button className="button" onClick={handleCreateSale}>Create Sale</button>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {showInvoiceModal && selectedSale ? (
        <div className="modal-overlay invoice-print-overlay" onClick={() => setShowInvoiceModal(false)}>
          <div className="modal-content invoice invoice-print-content" onClick={(e) => e.stopPropagation()}>
            <div className="invoice-head">
              <h3>Sales Invoice</h3>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }} className="print-hide">
                <div className="pill info">Invoice #{selectedSale.id.slice(0, 8).toUpperCase()}</div>
                <button className="button" style={{ width: 'auto' }} onClick={handlePrintInvoice}>Print</button>
                <button className="button secondary" style={{ width: 'auto' }} onClick={() => setShowInvoiceModal(false)}>Close</button>
              </div>
            </div>
            <div className="invoice-meta grid grid-2">
              <div className="list-item">
                <div className="muted">Vehicle</div>
                <strong>{selectedSale.vehicle_number}</strong>
                <div className="muted">{selectedSale.customer_name || 'Walk-in customer'}</div>
              </div>
              <div className="list-item">
                <div className="muted">Date</div>
                <strong>{formatDateTime(selectedSale.created_at)}</strong>
                <div className="muted">Items in this vehicle invoice: {selectedVehicleSales.length}</div>
              </div>
            </div>

            <table className="table" style={{ marginTop: '0.8rem' }}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Item</th>
                  <th>Unit Price</th>
                  <th>Quantity</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {selectedVehicleSales.map((sale, index) => (
                  <tr key={sale.id}>
                    <td>{index + 1}</td>
                    <td>{sale.product_name || sale.product_id}</td>
                    <td>PKR {sale.sale_price.toFixed(2)}</td>
                    <td>{sale.quantity_used}</td>
                    <td>PKR {(sale.sale_price * sale.quantity_used).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="invoice-summary">
              <div><span>Total Qty:</span> <strong>{invoiceQty}</strong></div>
              <div><span>Grand Total:</span> <strong>PKR {invoiceTotal.toFixed(2)}</strong></div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export default Sales
