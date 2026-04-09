import { useState, useEffect } from 'react'
import { invoke } from '@tauri-apps/api/tauri'

interface Product {
  id: string
  name: string
  brand?: string
  quantity: number
  cost_price: number
  sale_price: number
  created_at: string
  updated_at: string
}

interface Brand {
  id: string
  name: string
}

function Products() {
  const [products, setProducts] = useState<Product[]>([])
  const [brands, setBrands] = useState<Brand[]>([])
  const [search, setSearch] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [form, setForm] = useState({ name: '', brand: '', quantity: 0, cost_price: 0, sale_price: 0 })
  const [message, setMessage] = useState('')

  useEffect(() => {
    loadProducts()
    invoke<Brand[]>('list_brands').then(setBrands)
  }, [])

  const loadProducts = () => {
    invoke<Product[]>('list_products').then(setProducts)
  }

  const handleCreate = () => {
    invoke<string>('create_product', { name: form.name, brand: form.brand || null, quantity: form.quantity, costPrice: form.cost_price, salePrice: form.sale_price }).then(() => {
      loadProducts()
      setForm({ name: '', brand: '', quantity: 0, cost_price: 0, sale_price: 0 })
      setMessage('Product added successfully.')
      setShowForm(false)
    })
  }

  const handleEdit = (product: Product) => {
    setShowForm(true)
    setEditing(product.id)
    setForm({ name: product.name, brand: product.brand || '', quantity: product.quantity, cost_price: product.cost_price, sale_price: product.sale_price })
    setMessage('')
  }

  const handleUpdate = () => {
    if (editing) {
      invoke('update_product', { id: editing, name: form.name, brand: form.brand || null, quantity: form.quantity, costPrice: form.cost_price, salePrice: form.sale_price }).then(() => {
        loadProducts()
        setEditing(null)
        setForm({ name: '', brand: '', quantity: 0, cost_price: 0, sale_price: 0 })
        setMessage('Product updated successfully.')
        setShowForm(false)
      })
    }
  }

  const handleDelete = (id: string) => {
    invoke('delete_product', { id })
      .then(() => {
        setMessage('Product deleted successfully.')
        if (editing === id) {
          setEditing(null)
          setShowForm(false)
        }
        loadProducts()
      })
      .catch((error) => setMessage(String(error)))
  }

  const openCreateForm = () => {
    setEditing(null)
    setMessage('')
    setForm({ name: '', brand: '', quantity: 0, cost_price: 0, sale_price: 0 })
    setShowForm(true)
  }

  const filteredProducts = products.filter((product) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return (
      product.name.toLowerCase().includes(q) ||
      (product.brand || '').toLowerCase().includes(q)
    )
  })

  return (
    <div className="grid">
      <div>
        <h1 className="page-title">Products</h1>
        <p className="page-subtitle">Inventory control with fast create/edit workflows.</p>
      </div>

      {message ? <p className="pill info" style={{ marginBottom: '0.25rem' }}>{message}</p> : null}

      <div className={showForm ? 'split-layout' : 'split-layout split-single'}>
        <div className="card">
          <div className="card-header-row">
            <h3>Products List</h3>
            <button className="button" style={{ width: 'auto' }} onClick={openCreateForm}>Create Product</button>
          </div>
          <input
            className="input"
            placeholder="Search by product name or brand"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ marginBottom: '0.8rem' }}
          />
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Brand</th>
                <th>Qty</th>
                <th>Cost</th>
                <th>Sale</th>
                <th></th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{p.brand || '-'}</td>
                  <td>{p.quantity <= 4 ? <span className="pill danger">{p.quantity}</span> : p.quantity}</td>
                  <td>PKR {p.cost_price.toFixed(2)}</td>
                  <td>PKR {p.sale_price.toFixed(2)}</td>
                  <td>
                    <button className="button secondary" onClick={() => handleEdit(p)}>Edit</button>
                  </td>
                  <td>
                    <button className="button secondary" onClick={() => handleDelete(p.id)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filteredProducts.length === 0 ? <p className="muted">No products found for this search.</p> : null}
        </div>

        {showForm ? (
          <div className="card side-form">
            <div className="card-header-row">
              <h3>{editing ? 'Edit Product' : 'Create Product'}</h3>
              <button className="button secondary" style={{ width: 'auto' }} onClick={() => setShowForm(false)}>Close</button>
            </div>
            <div className="field-grid">
              <div className="form-field">
                <label className="form-label">Product Name</label>
                <input className="input" placeholder="e.g. Engine Oil" value={form.name} onChange={e => setForm({...form, name: e.target.value})} />
              </div>
              <div className="form-field">
                <label className="form-label">Brand</label>
                <select className="select" value={form.brand} onChange={e => setForm({...form, brand: e.target.value})}>
                  <option value="">Select Brand</option>
                  {brands.map((brand) => (
                    <option key={brand.id} value={brand.name}>{brand.name}</option>
                  ))}
                  {form.brand && !brands.some((brand) => brand.name === form.brand) ? (
                    <option value={form.brand}>{form.brand}</option>
                  ) : null}
                </select>
              </div>
              <div className="form-field">
                <label className="form-label">Quantity</label>
                <input className="input" type="number" placeholder="0" value={form.quantity} onChange={e => setForm({...form, quantity: parseInt(e.target.value) || 0})} />
              </div>
              <div className="form-field">
                <label className="form-label">Cost Price (PKR)</label>
                <input className="input" type="number" step="0.01" placeholder="0.00" value={form.cost_price} onChange={e => setForm({...form, cost_price: parseFloat(e.target.value) || 0})} />
              </div>
              <div className="form-field">
                <label className="form-label">Sale Price (PKR)</label>
                <input className="input" type="number" step="0.01" placeholder="0.00" value={form.sale_price} onChange={e => setForm({...form, sale_price: parseFloat(e.target.value) || 0})} />
              </div>
            </div>
            <div style={{ marginTop: '0.75rem' }}>
              {editing ? (
                <button className="button secondary" onClick={handleUpdate}>Update Product</button>
              ) : (
                <button className="button" onClick={handleCreate}>Create Product</button>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

export default Products