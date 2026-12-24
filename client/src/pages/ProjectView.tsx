import { useQuery } from "@tanstack/react-query";
import { useParams, useLocation } from "wouter";
import { Helmet } from "react-helmet-async";
import { ArrowLeft } from "lucide-react";
import SiteNav from "@/components/SiteNav";
import ProjectImage from "@/components/ProjectImage";
import MetalObject from "@/metal/MetalObject";
import { formFor } from "@/metal/forms";
import { usePortfolioMotion } from "@/hooks/usePortfolioMotion";
import { useSmoothScroll } from "@/hooks/useSmoothScroll";
import { Project } from "@shared/schema";
import { useEffect, useLayoutEffect, useState } from "react";
import { useAnalytics } from "@/utils/analytics";
import { useAuth } from "@/hooks/useAuth";
import ReactMarkdown from "react-markdown";

export default function ProjectView() {
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const [reportUrl, setReportUrl] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const { trackPageViewDebounced, trackProjectClick } = useAnalytics();
  const { isAuthenticated } = useAuth();
  const { reducedMotion } = usePortfolioMotion();
  useSmoothScroll(!reducedMotion);

  useLayoutEffect(() => { window.scrollTo(0, 0); }, [id]);

  useEffect(() => {
    if (id && !isAuthenticated) {
      trackPageViewDebounced(`/projects/${id}`);
    }
  }, [id, trackPageViewDebounced, isAuthenticated]);

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const { data: project, isLoading: projectLoading } = useQuery<Project>({
    queryKey: [`/api/project-by-id?id=${id}`],
    enabled: !!id,
  });

  useEffect(() => {
    setReportUrl(project?.projectUrl ? project.projectUrl.replace(/ /g, '%20') : null);
    setPdfError(false);
  }, [project]);

  const getReportType = (url: string) => {
    const pathname = new URL(url, 'https://www.luki90.com').pathname.toLowerCase();
    if (pathname.endsWith('.pdf')) return 'pdf';
    if (/\.docx?$/.test(pathname)) return 'word';
    return 'html';
  };

  const back = (
    <button type="button" onClick={() => {
      try { if (id) sessionStorage.setItem('portfolio-return-to', id); } catch { /* private mode */ }
      navigate('/');
    }} className="nav-button nav-back">
      <ArrowLeft size={18} />
      Back to Portfolio
    </button>
  );

  if (projectLoading) {
    return <main className="notice" role="status"><p>Loading project...</p></main>;
  }

  if (!project) {
    return (
      <main className="notice">
        <MetalObject form="mono" />
        <h1>Project Not Found</h1>
        <p>The project you're looking for doesn't exist.</p>
        <button type="button" onClick={() => navigate('/')} className="primary-button">Back to Portfolio</button>
      </main>
    );
  }

  const reportType = reportUrl ? getReportType(reportUrl) : null;
  const openReport = () => window.open(reportUrl!, '_blank');
  const frameStyle: React.CSSProperties = {
    border: 'none',
    transform: isMobile ? 'scale(0.4)' : 'scale(1)',
    transformOrigin: isMobile ? 'top left' : 'center',
    width: isMobile ? '250%' : '100%',
    height: isMobile ? '250%' : '100%',
    touchAction: 'manipulation',
    userSelect: 'none',
    WebkitUserSelect: 'none',
    WebkitTouchCallout: 'none',
  };

  return (
    <div className="site">
      <Helmet>
        <title>{project.title} | Brian Lu AI/ML Portfolio</title>
        <meta name="description" content={project.simplifiedDescription || project.title} />
        <meta property="og:title" content={`${project.title} | Brian Lu AI/ML Portfolio`} />
        <meta property="og:description" content={project.simplifiedDescription || project.title} />
        <meta property="og:url" content={`https://www.luki90.com/projects/${id}`} />
        {project.imageUrl && <meta property="og:image" content={`https://www.luki90.com${project.imageUrl}`} />}
        <link rel="canonical" href={`https://www.luki90.com/projects/${id}`} />
      </Helmet>
      <SiteNav left={back} />

      <main>
        <header className="project-hero page-gutter">
          <div className="project-hero-text">
            {project.category && <p className="project-category">{project.category}</p>}
            <h1>{project.title}</h1>
            <ul className="tags">{project.technologies.map((tech, index) => <li key={index}>{tech}</li>)}</ul>
            {reportUrl && (
              <button type="button" className="primary-button" onClick={() => {
                if (id && !isAuthenticated) trackProjectClick(parseInt(id), 'report');
                openReport();
              }}>View Full Report</button>
            )}
          </div>
          <MetalObject form={formFor(project)} />
        </header>

        <div className="project-body page-gutter">
          <div className="project-prose"><ReactMarkdown>{project.fullDescription}</ReactMarkdown></div>
          {project.imageUrl && <ProjectImage key={project.imageUrl} src={project.imageUrl} alt={project.title} />}

          {reportUrl && (
            <section className="report" aria-labelledby="report-title">
              <div className="report-head">
                <h2 id="report-title" className="display">Full Project Report</h2>
                {reportType !== 'word' && <button type="button" onClick={openReport} className="quiet-button">Open in New Tab</button>}
              </div>
              {reportType === 'word' ? (
                <div className="report-note">
                  <p>Open this Word document in a compatible document viewer.</p>
                  <a href={reportUrl} target="_blank" rel="noopener noreferrer" className="primary-button">Download Word report</a>
                </div>
              ) : pdfError ? (
                <div className="report-note">
                  <h3>Preview Not Available</h3>
                  <p>Unable to display the report preview. Open it in a new tab for better viewing.</p>
                  <button type="button" onClick={() => setPdfError(false)} className="quiet-button">Try Preview Again</button>
                </div>
              ) : (
                <div className="report-frame">
                  {reportType === 'pdf'
                    ? <iframe src={reportUrl} title={`${project.title} Report`} style={frameStyle} onError={() => setPdfError(true)} />
                    : <iframe src={reportUrl} sandbox="allow-scripts allow-downloads" title={`${project.title} Report`} style={frameStyle} />}
                </div>
              )}
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
