import { useState, useEffect } from 'react'
import { invoke } from '@tauri-apps/api/tauri'

interface Product {
  id: string
  name: string
  sale_price: number
}

function AddSale() {
  const [products, setProducts] = useState<Product[]>([])
  const [form, setForm] = useState({ vehicle_number: '', customer_name: '', product_id: '', quantity_used: 1, sale_price: 0 })

  useEffect(() => {
    invoke<Product[]>('list_products').then(setProducts)
  }, [])

  const handleProductChange = (product_id: string) => {
    const product = products.find(p => p.id === product_id)
    setForm({ ...form, product_id, sale_price: product ? product.sale_price : 0 })
  }

  const handleSubmit = () => {
    invoke<string>('create_sale', { vehicleNumber: form.vehicle_number, customerName: form.customer_name || null, productId: form.product_id, quantityUsed: form.quantity_used, salePrice: form.sale_price }).then(() => {
      alert('Sale created')
      setForm({ vehicle_number: '', customer_name: '', product_id: '', quantity_used: 1, sale_price: 0 })
    }).catch(alert)
  }

  return (
    <div className="grid">
      <div>
        <h1 className="page-title">Add Sale</h1>
        <p className="page-subtitle">Process sales with default pricing and quick inputs.</p>
      </div>
      <div className="card">
        <h3>Sale Details</h3>
        <div className="field-grid">
          <input className="input" placeholder="Vehicle Number" value={form.vehicle_number} onChange={e => setForm({...form, vehicle_number: e.target.value})} />
          <input className="input" placeholder="Customer Name" value={form.customer_name} onChange={e => setForm({...form, customer_name: e.target.value})} />
          <select className="select" value={form.product_id} onChange={e => handleProductChange(e.target.value)}>
            <option value="">Select Product</option>
            {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input className="input" type="number" placeholder="Quantity Used" value={form.quantity_used} onChange={e => setForm({...form, quantity_used: parseInt(e.target.value) || 1})} />
          <input className="input" type="number" step="0.01" placeholder="Sale Price" value={form.sale_price} onChange={e => setForm({...form, sale_price: parseFloat(e.target.value) || 0})} />
        </div>
        <div style={{ marginTop: '0.75rem' }}>
          <button className="button" onClick={handleSubmit}>Complete Sale</button>
        </div>
      </div>
    </div>
  )
}

export default AddSale