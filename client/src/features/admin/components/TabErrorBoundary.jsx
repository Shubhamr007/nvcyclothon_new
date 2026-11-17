import React from "react";
import { reportClientError } from "../../../utils/clientDiagnostics";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "../../../components/ui/button";

export class TabErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    const reference = reportClientError({ module: `admin-tab.${this.props.tabKey || "unknown"}`, code:"CLIENT_RENDER_FAILED", error });
    this.setState({ reference });
  }

  componentDidUpdate(prevProps) {
    if (prevProps.tabKey !== this.props.tabKey && this.state.hasError) {
      this.setState({ hasError: false, error: null });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onRetry) {
      this.props.onRetry();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl border border-rose-200 bg-white p-8 shadow-sm text-center max-w-lg mx-auto my-12 space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-8 ring-rose-50/50">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Something went wrong loading this section
            </h3>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">
              This section could not be displayed. Try again. If the issue continues, share the support reference with your administrator.
            </p>
          </div>
          {this.state.reference && <p className="text-xs text-slate-600">Support reference: <code>{this.state.reference}</code></p>}
          <div className="pt-2">
            <Button
              type="button"
              onClick={this.handleRetry}
              className="bg-[#0078d4] hover:bg-[#005a9e] text-white font-semibold text-xs px-4 py-2 rounded-xl inline-flex items-center gap-2 shadow-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry Tab</span>
            </Button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default TabErrorBoundary;
