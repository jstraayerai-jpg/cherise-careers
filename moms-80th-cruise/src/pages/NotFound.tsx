import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <div className="container-page py-24 text-center">
      <p className="eyebrow">Lost at sea</p>
      <h1 className="mt-2 text-4xl">We couldn’t find that page</h1>
      <p className="mt-4 text-lg text-muted">The cruise may have been removed from the list after new research.</p>
      <Link to="/options" className="btn btn-primary mt-8">
        See all cruise options
      </Link>
    </div>
  )
}
