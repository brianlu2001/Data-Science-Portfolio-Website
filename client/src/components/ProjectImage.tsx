import { useState } from 'react';

/** The project picture, whole and unobstructed. */
export default function ProjectImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <figure className="project-image"><img src={src} alt={alt} decoding="async" onError={() => setFailed(true)} /></figure>;
}
