import {useEffect, useRef} from 'react';

export function IdleWarning({seconds, stay, signOut}:{seconds:number; stay:()=>void; signOut:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const node = dialog.current;
    node?.showModal();
    return ()=>node?.close();
  },[]);
  return <dialog ref={dialog} className="idle-warning" onCancel={e=>e.preventDefault()}
    aria-labelledby="idle-title" aria-describedby="idle-message">
    <h2 id="idle-title">Still working?</h2>
    <p id="idle-message">After two hours of inactivity, House OS signs you out and reloads. Any unsaved changes will be lost.</p>
    <p role="timer">Signing out in {seconds} {seconds===1?'second':'seconds'}</p>
    <div><button type="button" className="btn primary" onClick={stay}>Stay signed in</button>
    <button type="button" className="btn" onClick={signOut}>Sign out now</button></div>
  </dialog>;
}
