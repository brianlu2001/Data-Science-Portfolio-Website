import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'wouter';
import type { Project, SiteSettings } from '@shared/schema';
import ContactSection from '@/components/ContactSection';
import ProjectStage, { type StageHandle } from '@/components/ProjectStage';
import RoleTypewriter from '@/components/RoleTypewriter';
import SiteNav from '@/components/SiteNav';
import GlassName from '@/glass/GlassName';
import { score } from '@/audio/score';
import { useAuth } from '@/hooks/useAuth';
import { usePortfolioMotion } from '@/hooks/usePortfolioMotion';
import { scrollToY, useSmoothScroll } from '@/hooks/useSmoothScroll';
import { useAnalytics } from '@/utils/analytics';

type Status = 'finished' | 'ongoing';
/** Sets the bio's opening sentence as a heading; the words themselves come from the admin unchanged. */
function splitBio(bio = '') {
  const [, lead = '', rest = bio] = /^\s*([^\n.!?]{8,90}[.!?])\s+([\s\S]+)$/.exec(bio) ?? [];
  return { lead, paragraphs: rest.split(/\n\s*\n/).map(text => text.trim()).filter(Boolean) };
}
const RETURN_KEY = 'portfolio-return-to';
let opened = false; // the opening plays once per visit

export default function Portfolio() {
  const [, navigate] = useLocation();
  const [status, setStatus] = useState<Status>('finished');
  const [open, setOpen] = useState(opened);
  const [pastHero, setPastHero] = useState(false);
  const hero = useRef<HTMLElement>(null);
  const stage = useRef<StageHandle>(null);
  const { trackPageViewDebounced, trackProjectClick } = useAnalytics();
  const { isAuthenticated } = useAuth();
  const { reducedMotion } = usePortfolioMotion();
  useSmoothScroll(!reducedMotion);

  useEffect(() => { if (!isAuthenticated) trackPageViewDebounced('/'); }, [trackPageViewDebounced, isAuthenticated]);

  // Never hold the page back for the opening, even if the graphics are slow to start.
  useEffect(() => {
    const timer = window.setTimeout(() => setOpen(true), 1500);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setPastHero(!entry.isIntersecting), { rootMargin: '-25% 0px 0px' });
    if (hero.current) observer.observe(hero.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { if (open) opened = true; }, [open]);

  const { data: projects = [], isLoading, isError, refetch } = useQuery<Project[]>({ queryKey: ['/api/projects-simple?view=card'] });
  const { data: siteSettings } = useQuery<SiteSettings>({ queryKey: ['/api/site-settings-simple'] });
  const shown = projects.filter(project => (project.status || 'finished') === status);

  const bio = splitBio(siteSettings?.bio ?? '');

  // Coming back from a project page lands on that project again.
  const ready = shown.length > 0;
  useLayoutEffect(() => {
    if (!ready) return;
    let id: string | null = null;
    try { id = sessionStorage.getItem(RETURN_KEY); sessionStorage.removeItem(RETURN_KEY); } catch { /* private mode */ }
    const index = id ? shown.findIndex(project => String(project.id) === id) : -1;
    if (index >= 0) requestAnimationFrame(() => stage.current?.goTo(index, true));
  }, [ready]);

  const view = (project: Project) => {
    if (!isAuthenticated) trackProjectClick(project.id, 'view');
    score.strike();
    navigate(`/projects/${project.id}`);
  };

  return (
    <div className="site">
      <SiteNav
        left={<button type="button" className="brand" data-hidden={!pastHero || undefined} tabIndex={pastHero ? 0 : -1} onClick={() => scrollToY(0)}>Brian Lu</button>}
        right={<a href="/admin" className="nav-button nav-admin">Admin</a>}
      />
      <main>
        <header ref={hero} className="hero" data-open={open || undefined}>
          <GlassName onReady={() => setOpen(true)} />
          <div className="hero-text page-gutter">
            <h1><span>Kuan-I</span> (Brian) Lu</h1>
            <div>
              <RoleTypewriter />
              <p>AI/ML/DS Project Portfolio</p>
            </div>
          </div>
        </header>

        <section className="intro page-gutter" aria-label="Introduction">
          <div className="bio">
            <div className="bio-lead">
              {bio.lead && <h2>{bio.lead}</h2>}
            {!!siteSettings?.logoUrls?.length && (
              <div className="schools">
                {siteSettings.logoUrls.map((url, i) => (
                  <span key={url + i}>
                    <img src={url} alt="" />
                    <i style={{ mask: `url("${url}") center / contain no-repeat`, WebkitMask: `url("${url}") center / contain no-repeat` }} />
                  </span>
                ))}
              </div>
            )}
            </div>
            <div className="bio-text">{bio.paragraphs.map((text, i) => <p key={i}>{text}</p>)}</div>
          </div>
        </section>

        <section className="index page-gutter" aria-labelledby="projects-title">
          <div className="index-head">
            <h2 id="projects-title" className="display">My Projects</h2>
            <div className="switch" role="group" aria-label="Project status" data-side={status}>
              <button type="button" aria-pressed={status === 'finished'} onClick={() => setStatus('finished')}>Finished</button>
              <button type="button" aria-pressed={status === 'ongoing'} onClick={() => setStatus('ongoing')}>Ongoing</button>
            </div>
          </div>
          {isLoading ? <div className="index-wait" role="status"><span className="sr-only">Loading projects</span>{Array.from({ length: 6 }, (_, i) => <i key={i} />)}</div>
            : isError ? <p className="index-note">The projects could not load. <button type="button" onClick={() => refetch()}>Try again</button></p>
            : !shown.length ? <p className="index-note">Coming soon...</p>
            : (
              <ol>
                {shown.map((project, i) => (
                  <li key={project.id}>
                    <button type="button" onClick={() => stage.current?.goTo(i)} onPointerEnter={event => { if (event.pointerType === 'mouse') score.hover(); }}>
                      <span>{project.title}</span>
                      <small>{project.category}</small>
                    </button>
                  </li>
                ))}
              </ol>
            )}
        </section>

        {ready && (
          <section aria-label={status === 'finished' ? 'Finished projects' : 'Ongoing projects'}>
            <ProjectStage key={status} ref={stage} projects={shown} showViewButton={status === 'finished'} onView={view} />
          </section>
        )}
      </main>
      <ContactSection siteSettings={siteSettings} />
    </div>
  );
}
