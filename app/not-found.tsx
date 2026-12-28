import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="page error-page">
      <div className="error-card">
        <div className="error-icon">?</div>
        <h1>Page introuvable</h1>
        <p>Cette adresse n’existe pas dans le Hub.</p>
        <Link href="/" className="primary-button">
          Retour à l’accueil
        </Link>
      </div>
    </main>
  );
}
