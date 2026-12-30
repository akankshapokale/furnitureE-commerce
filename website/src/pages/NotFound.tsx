import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import "../components/product/product-details.css";

const NotFound = () => (
  <section className="pd-page pd-empty">
    <div className="pd-container">
      <h1>Page not found</h1>
      <p>The page you are looking for does not exist or may have been moved.</p>
      <Link to="/" className="pd-dark-btn">
        <ArrowLeft size={17} /> Back to home
      </Link>
    </div>
  </section>
);

export default NotFound;
