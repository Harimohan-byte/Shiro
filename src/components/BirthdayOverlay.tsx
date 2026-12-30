import { Coffee, Sparkles } from 'lucide-react';

interface Props {
  open: boolean;
  name: string;
  onClose: () => void;
}

export function BirthdayOverlay({ open, name, onClose }: Props) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Happy Birthday">
      <div
        className="modal-card"
        style={{
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 14,
          background: 'linear-gradient(155deg, rgba(236, 219, 215, 0.96), rgba(225, 235, 240, 0.96))',
          color: '#1F2649',
        }}
      >
        <div
          style={{
            width: 68,
            height: 68,
            borderRadius: '50%',
            background: '#8B5E4A',
            color: '#FFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Coffee size={34} />
        </div>
        <h2 className="heading-display" style={{ fontSize: '2rem', margin: 0 }}>
          Happy Birthday, {name || 'Bhavyaa'}!
        </h2>
        <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.55, maxWidth: 400 }}>
          Coffee is on the house today. May your year ahead be filled with calm mornings, exciting
          chapters, and every dream you’re building toward.
        </p>
        <div className="footer-banner" style={{ color: '#1F2649', background: 'rgba(255,255,255,0.6)' }}>
          <Sparkles size={13} /> Made with love by Harimohan Mishra <Sparkles size={13} />
        </div>
        <button className="btn btn-primary" type="button" onClick={onClose}>
          Thank you, let’s open my planner
        </button>
      </div>
    </div>
  );
}
