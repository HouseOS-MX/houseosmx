import "./planning-tools.css";

type Destination = readonly [string, string];

export function goToPlanningSection(id: string) {
  const section = document.getElementById(id);
  if (!section) return;
  section.focus({preventScroll: true});
  section.scrollIntoView({block: "start"});
}

export function PlanningLinks({label, links}: {label: string; links: readonly Destination[]}) {
  return <nav className="planning-links" aria-label={label}>
    {links.map(([id, title]) =>
      <button key={id} className="btn" type="button" onClick={() => goToPlanningSection(id)}>{title}</button>
    )}
  </nav>;
}
