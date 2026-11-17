import React from "react";
import { reportClientError } from "../../../utils/clientDiagnostics";

export class AnalyticsErrorBoundary extends React.Component {
  state = { failed:false, reference:null };
  static getDerivedStateFromError() { return {failed:true}; }
  componentDidCatch(error) {
    const reference=reportClientError({module:this.props.scope || 'visitor-analytics',code:'CLIENT_RENDER_FAILED',error});
    this.setState({reference});
  }
  componentDidUpdate(previous) {
    if(previous.resetKey!==this.props.resetKey&&this.state.failed)this.setState({failed:false,reference:null});
  }
  render() {
    if(!this.state.failed)return this.props.children;
    const map=this.props.scope==='visitor-map';
    return <div role="alert" className="analytics-recovery"><h2>{map?'The map could not be displayed':'We could not display visitor analytics'}</h2><p>{map?'You can still use the country selector and read the report below. Try reloading the map.':'Try opening the report again. If the problem continues, share the support reference with your administrator.'}</p>{this.state.reference&&<p className="analytics-support-reference">Support reference: <code>{this.state.reference}</code></p>}<button type="button" onClick={()=>this.setState({failed:false,reference:null})}>{map?'Retry map':'Retry report'}</button></div>;
  }
}
