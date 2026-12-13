import {useState} from 'react';
import {ArrowRight,ArrowLeft,FileText,ShoppingBag} from 'lucide-react';

export function BrowserDemo(){
  const [view,open]=useState<'projects'|'request'|'checks'>('projects');
  const [reply,receive]=useState(false);
  const [fee,setFee]=useState(50);
  const [build,choose]=useState(1);
  const [ran,run]=useState(false);
  const rows=[999,1000,1001].map(order=>{
    const expected=order>=1000?0:fee;
    const actual=(build===1?order>1000:order>=1000)?0:build===3?75:50;
    return {order,expected,actual};
  });
  const passed=rows.filter(r=>r.expected===r.actual).length;
  return <>
    <header className="masthead"><div className="frame masthead-inner">
      <button className="wordmark" onClick={()=>open('projects')}><span className="brand-fold"/>BriefReady</button>
      <button className="button secondary help-button" onClick={()=>location.hash=''}>Exit demo</button>
    </div></header>
    <main className="frame quick-main sample">
      {view!=='projects'&&<button className="button quiet" onClick={()=>open('projects')}><ArrowLeft/>Projects</button>}
      <p className="muted">Business Workspace · Browser demo · Sample data resets on exit</p>
      {view==='projects'?<>
        <h1>Projects</h1>
        <div className="sample-grid">
          <article className="paper"><FileText/><h2>Delivery rules</h2>
            <p>Review a shop owner’s request and clarify when customers qualify for free delivery.</p>
            <button className="button secondary" onClick={()=>open('request')}>Explore client request <ArrowRight/></button>
          </article>
          <article className="paper"><ShoppingBag/><h2>Checkout verification</h2>
            <p>Test a reviewed shipping policy against three sample checkout builds.</p>
            <button className="button primary" onClick={()=>open('checks')}>Open ProofEngine <ArrowRight/></button>
          </article>
        </div>
      </>:view==='request'?<>
        <h1>Delivery rules</h1>
        <article className="paper">
          <h2>Original message</h2>
          <p>“We want free shipping over ₹1,000. Show the delivery charge before payment.”</p>
          <h2>Undefined delivery cost</h2>
          <p>What should delivery cost below ₹1,000? Does an order of exactly ₹1,000 ship free?</p>
          {!reply?<button className="button primary" onClick={()=>receive(true)}>Receive sample client reply</button>:<>
            <p className="demo-entry">“Charge ₹50 below ₹1,000. At ₹1,000 and above, shipping is free.”</p>
            <button className="button primary" onClick={()=>{setFee(50);run(false);open('checks');}}>Approve scope and test <ArrowRight/></button>
          </>}
        </article>
      </>:<>
        <h1>ProofEngine · Scope v{fee===50?1:2}</h1>
        <article className="paper">
          <h2>Checkout verification</h2>
          <p>Charge ₹{fee} below ₹1,000 and ship free at ₹1,000 or more. These checks use simulated checkout rules in your browser.</p>
          <div className="actions">
            <select className="button secondary" aria-label="Checkout build" value={build} onChange={e=>{choose(Number(e.target.value));run(false);}}>
              {[1,2,3].map(i=><option key={i} value={i}>Checkout {i}</option>)}
            </select>
            <button className="button primary" onClick={()=>run(true)}>Run checks</button>
            <button className="button secondary" onClick={()=>{setFee(fee===50?75:50);run(false);}}>{fee===50?'Load revised delivery fee':'Restore original fee'}</button>
          </div>
          {ran&&<><strong role="status">{passed} of 3 checks passed</strong>
            <table><thead><tr><th>Order</th><th>Expected</th><th>Actual</th><th>Result</th></tr></thead>
              <tbody>{rows.map(r=><tr key={r.order}><td>₹{r.order}</td><td>₹{r.expected}</td><td>₹{r.actual}</td>
                <td className={r.actual===r.expected?'':'danger'}>{r.actual===r.expected?'Passed':'Failed'}</td></tr>)}</tbody>
            </table>
            {passed===3?<button className="button secondary" onClick={()=>window.print()}>Print delivery report</button>:
              <p>Check the {build===1?'free shipping threshold':'delivery fee'} and try another checkout build.</p>}
          </>}
        </article>
      </>}
    </main>
  </>;
}
