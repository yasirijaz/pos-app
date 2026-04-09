import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/tauri'

interface Brand {
  id: string
  name: string
}

function Brands() {
  const [name, setName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [brands, setBrands] = useState<Brand[]>([])
  const [message, setMessage] = useState('')

  const loadBrands = () => {
    invoke<Brand[]>('list_brands').then(setBrands)
  }

  useEffect(() => {
    loadBrands()
  }, [])

  const handleCreateOrUpdate = () => {
    const action = editingId
      ? invoke('update_brand', { id: editingId, name })
      : invoke<string>('create_brand', { name })
    action
      .then(() => {
        setName('')
        setEditingId(null)
        setMessage('Brand added successfully.')
        loadBrands()
      })
      .catch((error) => setMessage(String(error)))
  }

  const handleEdit = (brand: Brand) => {
    setEditingId(brand.id)
    setName(brand.name)
  }

  const handleDelete = (id: string) => {
    invoke('delete_brand', { id })
      .then(() => {
        if (editingId === id) {
          setEditingId(null)
          setName('')
        }
        setMessage('Brand deleted successfully.')
        loadBrands()
      })
      .catch((error) => setMessage(String(error)))
  }

  return (
    <div className="grid">
      <div>
        <h1 className="page-title">Brands</h1>
        <p className="page-subtitle">Add and manage brands for product creation.</p>
      </div>

      {message ? <p className="pill info">{message}</p> : null}

      <div className="grid grid-2">
        <div className="card">
          <h3>{editingId ? 'Edit Brand' : 'Add Brand'}</h3>
          <div className="form-field">
            <label className="form-label">Brand Name</label>
            <input className="input" placeholder="e.g. Shell" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.6rem' }}>
            <button className="button" style={{ width: 'auto' }} onClick={handleCreateOrUpdate}>
              {editingId ? 'Update Brand' : 'Add Brand'}
            </button>
            {editingId ? (
              <button className="button secondary" style={{ width: 'auto' }} onClick={() => { setEditingId(null); setName('') }}>
                Cancel
              </button>
            ) : null}
          </div>
        </div>

        <div className="card">
          <h3>Brand List</h3>
          <ul className="list">
            {brands.map((brand) => (
              <li key={brand.id} className="list-item" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem' }}>
                <span>{brand.name}</span>
                <span style={{ display: 'flex', gap: '0.4rem' }}>
                  <button className="button secondary" style={{ width: 'auto' }} onClick={() => handleEdit(brand)}>Edit</button>
                  <button className="button secondary" style={{ width: 'auto' }} onClick={() => handleDelete(brand.id)}>Delete</button>
                </span>
              </li>
            ))}
            {brands.length === 0 ? <li className="list-item muted">No brands yet.</li> : null}
          </ul>
        </div>
      </div>
    </div>
  )
}

export default Brands
