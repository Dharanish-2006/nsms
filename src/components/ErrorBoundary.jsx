import { Component } from "react";

const RELOAD_KEY = "nsms-chunk-reload";

export function isChunkError(error) {
  const text = `${error?.name ?? ""} ${error?.message ?? ""}`;
  return /dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError|error loading dynamically/i.test(
    text,
  );
}

export function reloadOnceForNewVersion() {
  try {
    if (sessionStorage.getItem(RELOAD_KEY)) return false;
    sessionStorage.setItem(RELOAD_KEY, "1");
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

export class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    console.error("Unhandled UI error", error, info.componentStack);
    if (isChunkError(error)) reloadOnceForNewVersion();
  }

  componentDidUpdate(prev) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="fullscreen-message" role="alert">
        <h1>This page ran into a problem</h1>
        <p>
          Reloading the page usually fixes it. If it keeps happening, contact support.
        </p>
        <button className="primary-button" onClick={() => window.location.reload()}>
          Reload page
        </button>
      </div>
    );
  }
}
