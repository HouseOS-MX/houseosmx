"use client";

import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";
import { apapacho } from "@/config/properties/apapacho";

const roomLabel = (id: string) => {
  const room = apapacho.rooms.find((x) => x.id === id);
  return room ? `${id.replace("room-", "Room ")} · ${room.name}` : id.replace("room-", "Room ");
};

export default function OverviewPage() {
  const { state } = useHouseRuntime();
  const sim = state.simulation;
  const occ = Math.round((sim.occupiedBeds / 122) * 100);
  const exceptions = Object.entries(state.rooms).filter(([, status]) =>
    ["AT_RISK", "BLOCKED", "BED_BUG_CONTAINMENT", "INSPECTION_DUE"].includes(status)
  );
  const openIssues = exceptions.length;
  const sound = state.eventItems.find((x) => x.id === "sound")?.state || "AT_RISK";
  const currentClock = `${String(Math.floor(sim.minute / 60)).padStart(2, "0")}:${String(sim.minute % 60).padStart(2, "0")}`;

  const healthLabel =
    sim.minute < 11 * 60
      ? "Opening stable"
      : sim.minute < 14 * 60
        ? "Turnover pressure active"
        : sim.minute < 19 * 60
          ? "Arrival window active"
          : sim.minute < 23 * 60
            ? "Friday event operating"
            : "Quiet-hours transition";

  const healthText =
    sim.scenario === "STRESS"
      ? "The house is under simulated pressure. Capacity, room readiness and event dependencies require active management."
      : sim.scenario === "RECOVERY"
        ? "Strong execution is reducing exceptions earlier and protecting the next operating window."
        : "The house is progressing through a normal Friday operating day. Advance the simulation to watch conditions propagate.";

  const rhythm = [
    ["11:00", "Check-out", "Guest departure deadline"],
    ["11:20", "Cleaning list released", "Reception → cleaning"],
    ["13:50", "Bed / room inspection", "Volunteer verification"],
    ["14:00", "Check-in + weekday bar", "Guest arrival window begins"],
    [currentClock, "Evening operating window", "Friday rooftop event active"],
    ["23:00", "Quiet hours", "Noise-control handoff"],
  ];

  return (
    <div className="page overview311">
      <PageHeader
        eyebrow={`Friday · simulated ${currentClock} CDMX`}
        title="House overview"
        right={
          <>
            Level 3.11 / operate · anticipate · verify outcomes · control money
            <br />
            financial + occupancy values marked SIM are illustrative
          </>
        }
      />

      <div className="grid">
        <section className="card dark house-state311">
          <div className="cardhead">
            <h3>House state</h3>
            <span>now / simulated</span>
          </div>
          <div className="health311">
            <div className="dial311" />
            <div className="healthtext311">
              <h2>{healthLabel}</h2>
              <p>{healthText}</p>
            </div>
          </div>
          <div className="state-grid311">
            <div className="state-cell311">
              <div className="label">Inventory</div>
              <b>122</b>
              <span>beds · 6 private rooms</span>
            </div>
            <div className="state-cell311">
              <div className="label">Occupied</div>
              <b>{sim.occupiedBeds}</b>
              <span>{occ}% · SIM</span>
            </div>
            <div className="state-cell311">
              <div className="label">Open issues</div>
              <b>{openIssues}</b>
              <span>{openIssues ? `${openIssues} active exceptions` : "no open exceptions"}</span>
            </div>
          </div>
        </section>

        <Card title="Operating rhythm" meta="actual intake times" className="rhythm311">
          <div className="rhythm-line311">
            {rhythm.map(([time, title, desc], i) => (
              <div className={`rhythm-item311 ${i === 4 ? "active" : ""}`} key={`${time}-${title}`}>
                <span className="time311">{time}</span>
                <div>
                  <b>{title}</b>
                  <p>{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <section className="card orange event311">
          <div className="eventday311">Friday / social rhythm</div>
          <h2>Party with DJ / Band</h2>
          <p>
            The intake identifies Friday as the management-led rooftop party. House OS treats the event as an operational state spanning bar, reception, cleaning, noise control and night handover.
          </p>
          <div className="eventmeta311">
            <div><b>Location</b><span>4F rooftop</span></div>
            <div><b>Owner</b><span>Management</span></div>
            <div><b>Risk</b><span>Noise + bathrooms</span></div>
            <div><b>Quiet</b><span>23:00</span></div>
          </div>
        </section>

        <section className="kpi-strip311">
          <div className="kpi311"><span className="label">Occupancy</span><b>{occ}%</b><em>{sim.occupiedBeds} / 122 · SIM</em></div>
          <div className="kpi311"><span className="label">ADR</span><b>$418</b><em>MXN · SIM</em></div>
          <div className="kpi311"><span className="label">Reception rev.</span><b>$49.8k</b><em>MXN · SIM</em></div>
          <div className="kpi311"><span className="label">Bar rev.</span><b>$21.4k</b><em>MXN · SIM</em></div>
          <div className="kpi311"><span className="label">Housekeeping</span><b>92%</b><em>verified · SIM</em></div>
        </section>

        <Card title="Exceptions needing attention" meta="simulated cases / intake categories" className="attention311">
          <div className="rows">
            {exceptions.length ? (
              exceptions.slice(0, 6).map(([id, status]) => (
                <div className="row" key={id}>
                  <div>
                    <b>{roomLabel(id)}</b>
                    <p>{status.replaceAll("_", " ")} · downstream readiness affected.</p>
                  </div>
                  <Status state={status} />
                </div>
              ))
            ) : (
              <div className="row">
                <div><b>No active exceptions</b><p>The house is operating inside standard.</p></div>
                <Status state="READY" />
              </div>
            )}
            <div className="row">
              <div><b>Friday Party sound path</b><p>Event readiness is shared with Event Command and Bar Dashboard.</p></div>
              <Status state={sound} />
            </div>
          </div>
        </Card>

        <Card title="Recurring problem memory" meta="ranked in intake" className="recurrence311">
          {[
            ["1", "Wi‑Fi issues", "Frequent guest complaint + repeated review theme", "ACTIVE"],
            ["2", "Payment terminals", "Front desk / revenue interruption risk", "WATCH"],
            ["3", "Bar neon lights", "Known high-maintenance point", "OPEN"],
            ["4", "Instructions not followed", "Reception + bar compliance problem", "PATTERN"],
            ["5", "Bathroom cleanliness", "Higher risk during parties / heavy rain", "ACTIVE"],
          ].map(([rank, title, sub, stateLabel]) => (
            <div className="problem311" key={rank}>
              <span className="rank311">{rank}</span>
              <div><b>{title}</b><div className="sub311">{sub}</div></div>
              <span>{stateLabel}</span>
            </div>
          ))}
        </Card>

        <Card title="House map / rooms + high-maintenance areas" meta="actual room names / simulated state" className="floors311">
          <div className="floor-grid311">
            {[1, 2, 3].map((floor) => (
              <div className="floor311" key={floor}>
                <div className="floor-head311"><b>Floor {floor}</b><span>{apapacho.rooms.filter((r) => r.floor === floor).length} rooms</span></div>
                <div className="floor-rooms311">
                  {apapacho.rooms.filter((r) => r.floor === floor).map((room) => {
                    const status = state.rooms[room.id];
                    return (
                      <div className={`floor-room311 ${String(status).toLowerCase().replaceAll("_", "-")}`} key={room.id}>
                        <b>{room.id.replace("room-", "").padStart(2, "0")}</b>
                        <span>{room.name}</span>
                        <small>{String(status).replaceAll("_", " ")}</small>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Daily briefing — generated from house state" meta="intake says no current briefing" className="briefing311">
          <div className="brief-list311">
            <div className="brief-item311"><div className="label">Protect tonight</div><b>Quiet-hour transition</b><p>Party noise is a known recurring problem. Night guard must own the 23:00 transition, not merely observe it.</p></div>
            <div className="brief-item311"><div className="label">Verify</div><b>3F bathroom cleanliness</b><p>Cleaning action is not enough. Evidence and post-clean verification are required after the failed check.</p></div>
            <div className="brief-item311"><div className="label">Revenue continuity</div><b>Payment terminal backup</b><p>Terminal issues are the #2 recurring problem. Reception needs a confirmed alternative before peak check-ins.</p></div>
            <div className="brief-item311"><div className="label">Guest experience</div><b>Wi‑Fi recovery communication</b><p>Wi‑Fi is both the #1 recurring issue and the most common recorded complaint.</p></div>
          </div>
        </Card>

        <Card title="House OS ownership loop" meta="outcome ≠ activity" className="ownership-card311">
          <div className="ownerloop311">
            <div className="loop311"><b>OWNER</b><span>one accountable person</span></div>
            <div className="loop311"><b>OUTCOME</b><span>what must be true</span></div>
            <div className="loop311"><b>EVIDENCE</b><span>proof, not assertion</span></div>
            <div className="loop311"><b>VERIFY</b><span>standard met?</span></div>
            <div className="loop311"><b>LEARN</b><span>pattern → system</span></div>
          </div>
          <div className="divider311" />
          <p className="policy"><strong>Prototype principle:</strong> a task can be physically attempted and still remain open. Dependencies, photos, visits, messages or partial completion do not close ownership until the required outcome is verified.</p>
        </Card>
      </div>
    </div>
  );
}
