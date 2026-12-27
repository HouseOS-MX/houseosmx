import {dormGroups} from "@/domain/dorm-inspection";
import {DORM_STANDARD} from "@/domain/turnover-acceptance";
import {PRIVATE_ROOM_SECTIONS, type PrivateRoomCheck} from "@/domain/private-room-inspection";
import {
  PRIVATE_ROOM_STANDARD, TURNOVER_ACCEPTANCE_CRITERIA, type TurnoverAcceptanceCriterion,
  type TurnoverAcceptanceCriterionId, type TurnoverStandard,
} from "@/domain/turnover-acceptance";
import styles from "./FrontDeskCommand311.module.css";

type Props = {
  workId: string;
  standard: TurnoverStandard;
  accepted: readonly TurnoverAcceptanceCriterionId[];
  disabled: boolean;
  onCheck: (id: string, criterion: TurnoverAcceptanceCriterionId) => void;
};

export function TurnoverAcceptanceChecklist({workId, standard, accepted, disabled, onCheck}: Props) {
  function checks(rows: readonly TurnoverAcceptanceCriterion[]) {
    return <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(220px,100%),1fr))",gap:6}}>
      {rows.map(criterion => <label key={criterion.id}
        style={{display:"flex",alignItems:"flex-start",gap:8,fontSize:12,lineHeight:1.35,cursor:disabled?"default":"pointer",opacity:disabled ? .55 : 1}}>
        <input data-testid={`turnover-check-${workId}-${criterion.id}`} type="checkbox"
          checked={accepted.includes(criterion.id)} disabled={disabled}
          onChange={() => onCheck(workId,criterion.id)}/>
        <span>{criterion.label}</span>
      </label>)}
    </div>;
  }

  return <div data-testid={`turnover-acceptance-${workId}`} style={{marginTop:12}}>
    {standard===DORM_STANDARD?dormGroups.map(([title,rows])=><section key={title}>
      <h4 style={{fontSize:13,margin:"14px 0 8px"}}>{title} · {rows.filter(c=>accepted.includes(c.id)).length}/{rows.length}</h4>
      {checks(rows)}
    </section>):standard !== PRIVATE_ROOM_STANDARD ? checks(TURNOVER_ACCEPTANCE_CRITERIA) :
      PRIVATE_ROOM_SECTIONS.map(section => {
        const rows = section.groups.flatMap<PrivateRoomCheck>(group => group.checks);
        const done = rows.filter(row => accepted.includes(row.id)).length;
        return <details key={section.title} className={styles.inspectionDisclosure} open={section.title === "Bathroom"}>
          <summary><b>{section.title}</b><span>{done}/{rows.length} checks</span></summary>
          {section.title === "Bathroom" && <p>Inspect without running water or flushing the toilet.</p>}
          {section.groups.map(group => <section key={group.title} aria-label={section.title+" · "+group.title}>
            <h4 style={{fontSize:13,margin:"14px 0 8px"}}>{group.title}</h4>
            {checks(group.checks)}
          </section>)}
        </details>;
      })}
  </div>;
}
