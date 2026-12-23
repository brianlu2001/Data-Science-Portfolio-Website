import MetalObject from '@/metal/MetalObject';

export default function NotFound() {
  return (
    <main className="notice">
      <MetalObject form="mono" />
      <h1>Page not found</h1>
      <p>There is nothing at this address.</p>
      <a href="/" className="primary-button">Back to Portfolio</a>
    </main>
  );
}
