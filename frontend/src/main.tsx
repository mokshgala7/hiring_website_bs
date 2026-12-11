import React from "react";
import { createRoot } from "react-dom/client";
import { Candidate } from "./Candidate";
import { Admin } from "./Admin";
import "./style.css";
function App() {
  return (
    <>
      <header>
        <div className="headerinner">
          <a href="/" aria-label="BeyondSure home">
            <img src="/beyondsure.png" alt="BeyondSure" />
          </a>
          <span>Recruitment Assessment</span>
        </div>
      </header>
      {location.pathname === "/admin" ? <Admin /> : <Candidate />}
      <footer>
        <b>BeyondSure</b>
        <span>Recruitment Assessment</span>
      </footer>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
