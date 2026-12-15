import Link from "next/link";
import {getThreeSOverview, type ThreeSOverview} from "@/server/three-s-read";
import styles from "./senses.module.css";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Senses = ThreeSOverview["senses"];
type Reading = Senses["recentObservations"][number];
const names: Record<string, string> = {
  GUEST_BIRTHDAY_ACTIVATION: "Guest birthdays",
  GUEST_DOB_CAPTURE: "Dates of birth",
  GUEST_NATIONALITY_CAPTURE: "Guest countries",
  TURNOVER_READINESS: "Room and bed readiness",
  EVENT_EXECUTION_READINESS: "Event readiness",
  OCCUPANCY_OPERATING_STATE: "Future occupancy",
  BAR_REVENUE_PACE: "Bar sales pace",
};
const sourceLabels: Record<string, string> = {
  guest_dob_presence: "Dates of birth",
  guest_nationality_capture: "Guest countries",
  event_execution_readiness: "Event readiness",
  guest_birthday_activation: "Guest birthdays",
  bar_revenue_pace: "Bar sales pace",
  turnover_readiness: "Room and bed readiness",
  future_occupancy: "Future occupancy",
};
const localTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Mexico_City", month: "short", day: "numeric", year: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

function Timestamp({stamp}: {stamp: string | null}) {
  if (!stamp || !Number.isFinite(Date.parse(stamp))) return <>Time unavailable</>;
  return <time dateTime={stamp}>{localTime.format(new Date(stamp))}</time>;
}

function readable(text: string) {
  if (!/^[A-Z_]+$/.test(text)) return text;
  return text.charAt(0) + text.slice(1).toLowerCase().replaceAll("_", " ");
}

function readingText(o: Reading, showReferences = true) {
  const payload = o.payload_json ?? {};
  const reference = (key: string) => typeof payload[key] === "string" ? payload[key] : "";
  const parts: string[] = [];
  if (o.numeric_value != null) parts.push([o.numeric_value, o.unit].filter(x => x != null && x !== "").join(" "));
  if (o.text_value) parts.push(readable(o.text_value));
  if (o.observation_type === "GUEST_BIRTHDAY_ACTIVATION") {
    parts.push("Birthday " + (reference("birthdayDate") || "unknown"), reference("occurrence") || "Unresolved identity");
  } else if (["GUEST_DOB_CAPTURE", "GUEST_NATIONALITY_CAPTURE"].includes(o.observation_type)) {
    const count = Number(payload.unknownCount);
    if (reference("guestRef")) {
      if (showReferences) parts.push("Guest " + reference("guestRef"));
    }
    else if (count > 0) parts.push(count + (count === 1 ? " unresolved guest" : " unresolved guests"));
  } else if (o.observation_type === "TURNOVER_READINESS") {
    if (reference("unitRef")) parts.push("Unit " + reference("unitRef"));
    if (showReferences && reference("requirementId")) parts.push("Requirement " + reference("requirementId"));
  }
  return parts.join(" · ") || "No value recorded";
}

function Sources({devices}: Pick<Senses,"devices">) {
  const rows = devices.map(device => {
    const status = device.status.trim().toUpperCase();
    const online = status === "ONLINE" || status === "ACTIVE";
    return {device, status, online, review: !online || Boolean(device.last_error)};
  }).sort((a,b) => Number(b.review) - Number(a.review));
  const review = rows.filter(row => row.review).length;
  return <section className={styles.panel} aria-labelledby="sources">
    <header className={styles.lead}>
      <div>
        <h2 id="sources">Source status</h2>
        <p>{!rows.length ? "No sources registered" : rows.filter(row => row.online).length + " of " + rows.length + " report online"}</p>
      </div>
      {rows.length > 0 && <span className={review ? styles.alert : styles.clear}>
        {review ? review + " to review" : "No reported errors"}
      </span>}
    </header>
    {rows.length > 0 && <ul>
      {rows.map(({device, status, review}) => <li className={styles.source} key={device.id}>
        <div><strong>{Object.hasOwn(sourceLabels, device.sense_type) ? sourceLabels[device.sense_type] : device.name}</strong>
          <small>{device.zone || "No zone assigned"} · {Object.hasOwn(sourceLabels, device.sense_type) ? device.name : readable(device.sense_type.toUpperCase())}</small></div>
        <span className={review ? styles.warn : styles.online}>{readable(status) || "Unknown"}{device.last_error && " · Error reported"}</span>
        <div className={styles.stamp}><small>Last reading</small>{device.last_observation_at ? <Timestamp stamp={device.last_observation_at}/> : "No time recorded"}</div>
      </li>)}
    </ul>}
  </section>;
}

function Observations({recentObservations, devices}: Pick<Senses,"recentObservations"|"devices">) {
  const sources = new Map(devices.map(d => [d.id, d.name]));
  const groups = new Map<string, Reading[]>();
  // The shared read already returns the newest 100 in descending time order.
  for (const observation of recentObservations) {
    const group = groups.get(observation.observation_type);
    if (group) group.push(observation);
    else groups.set(observation.observation_type, [observation]);
  }
  return <section className={styles.panel} aria-labelledby="readings">
    <header className={styles.section}>
      <h2 id="readings">Recent observations</h2>
      <span>{recentObservations.length ? "Latest " + recentObservations.length + " · Grouped by topic" : ""}</span>
    </header>
    {!groups.size && <p className={styles.empty}>No observations recorded yet.</p>}
    {Array.from(groups, ([type, readings]) => {
      const latest = readings[0];
      const label = Object.hasOwn(names, type) ? names[type] : readable(type);
      return <details key={type}>
        <summary>
          <span className={styles.topic}>{label} <span className={styles.count}>{readings.length}</span></span>
          <span className={styles.preview}>{readingText(latest, false)}</span>
          <Timestamp stamp={latest.occurred_at}/>
        </summary>
        <ol aria-label={label + " observations, newest first"}>
          {readings.map(o => <li className={styles.reading} key={o.id}>
            <div>{readingText(o)}<small>{sources.get(o.device_id) ?? "Source unavailable"}</small></div>
            <Timestamp stamp={o.occurred_at}/>
          </li>)}
        </ol>
      </details>;
    })}
  </section>;
}

function Music({recentMusic}: Pick<Senses,"recentMusic">) {
  return <section className={styles.panel} aria-labelledby="music">
    <header className={styles.section}><h2 id="music">Music</h2><span>{recentMusic.length} recent {recentMusic.length === 1 ? "detection" : "detections"}</span></header>
    {recentMusic.length ? <ul>{recentMusic.map(m => <li className={styles.reading} key={m.id}>
      <div><strong>{m.title || "Unknown track"}</strong><small>{m.artist || "Unknown artist"}{m.level_dbfs != null && " · " + m.level_dbfs + " dBFS"}</small></div>
      <Timestamp stamp={m.detected_at}/>
    </li>)}</ul> : <p className={styles.empty}>No music detections recorded yet.</p>}
  </section>;
}

export default async function SensesPage() {
  let senses: Senses | undefined;
  try {
    senses = (await getThreeSOverview()).senses;
  } catch {
    // An unavailable read must never look like an empty or healthy house.
  }
  return <div className={styles.page}>
    <header className={styles.header}>
      <div><p className="eyebrow">House intelligence · Mexico City time</p><h1>Senses</h1></div>
      <nav aria-label="House intelligence">
        <Link aria-current="page" href="/operations/senses">Senses</Link>
        <Link href="/operations/signals">Signals</Link>
        <Link href="/operations/standards">Standards</Link>
      </nav>
    </header>
    {senses ? <>
      <Sources devices={senses.devices}/>
      <Observations recentObservations={senses.recentObservations} devices={senses.devices}/>
      <Music recentMusic={senses.recentMusic}/>
    </> : <section role="alert" className={styles.panel}>
      <div className={styles.empty}><h2>Senses unavailable</h2><p>We couldn’t load source status or observations. Refresh the page to try again.</p></div>
    </section>}
  </div>;
}
