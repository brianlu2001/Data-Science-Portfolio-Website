import { SiteSettings } from '@shared/schema';

const DEFAULTS = {
  contactEmail: 'brian901231@gmail.com',
  contactPhone: '8056897961',
  linkedinUrl: 'https://www.linkedin.com/in/kuan-i-lu/',
};

export default function ContactSection({ siteSettings }: { siteSettings?: SiteSettings }) {
  const { contactEmail, contactPhone, linkedinUrl } = siteSettings || DEFAULTS;
  const phone = contactPhone ? `(${contactPhone.slice(0, 3)}) ${contactPhone.slice(3, 6)}-${contactPhone.slice(6)}` : null;
  return (
    <footer className="contact page-gutter">
      <h2 className="display">Get In Touch</h2>
      <ul>
        {contactEmail && <li><a href={`mailto:${contactEmail}`}><span>Email</span><strong>{contactEmail}</strong></a></li>}
        {phone && <li><a href={`tel:+1${contactPhone}`}><span>Phone</span><strong>{phone}</strong></a></li>}
        {linkedinUrl && <li><a href={linkedinUrl} target="_blank" rel="noopener noreferrer"><span>LinkedIn</span><strong>Connect with me</strong></a></li>}
      </ul>
      <p className="credits">Music plays live from recorded instruments. <a href="/audio/score/CREDITS.txt" target="_blank" rel="noopener noreferrer">Sound credits</a></p>
    </footer>
  );
}
