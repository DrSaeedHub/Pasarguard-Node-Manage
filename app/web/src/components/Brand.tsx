export function BrandMark() {
  // A shield enclosing a small node graph — the manager guards a mesh of nodes.
  return (
    <span className="brand__mark" aria-hidden>
      <svg viewBox="0 0 24 24" fill="none">
        <path
          d="M12 2.2 4.5 5.2v6.1c0 4.4 3.1 8.1 7.5 9.5 4.4-1.4 7.5-5.1 7.5-9.5V5.2L12 2.2Z"
          fill="rgba(255,255,255,0.14)"
          stroke="rgba(255,255,255,0.85)"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="8.6" r="1.7" fill="#fff" />
        <circle cx="8.2" cy="13.6" r="1.4" fill="#fff" />
        <circle cx="15.8" cy="13.6" r="1.4" fill="#fff" />
        <path d="M12 8.6 8.2 13.6M12 8.6l3.8 5M8.2 13.6h7.6" stroke="#fff" strokeWidth="0.9" />
      </svg>
    </span>
  );
}

export function Brand() {
  return (
    <div className="brand">
      <BrandMark />
      <div>
        <div className="brand__name">
          Pasar<span>Guard</span> Manager
        </div>
        <span className="brand__tag">node control plane</span>
      </div>
    </div>
  );
}
