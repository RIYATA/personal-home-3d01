import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./styles.css";

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    console.error("Snowline Home failed to start", error, info);
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <section className="boot-fallback is-error" role="alert">
        <div>
          <span>SNOWLINE HOME</span>
          <h1>这一页没有展开</h1>
          <p>3D 场景初始化失败。重新加载后会再次尝试进入故事书。</p>
          <button type="button" onClick={() => window.location.reload()}>重新加载</button>
        </div>
      </section>
    );
  }
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
