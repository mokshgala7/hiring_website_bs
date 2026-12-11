import React from "react";
import { createRoot } from "react-dom/client";
import { Candidate } from "./Candidate";
import { Admin } from "./Admin";
import "./style.css";
function App() {
  if (location.pathname === "/") {
    return (
      <div className="public-landing">
        <main>
          <img src="/beyondsure.png" alt="BeyondSure" />
          <h1>Recruitment Assessment Portal</h1>
          <p>Welcome to the BeyondSure Recruitment Assessment Portal.</p>
          <p>
            Please use the unique assessment link provided in your invitation
            email to access your assessment.
          </p>
        </main>
        <footer>© 2026 BeyondSure. All rights reserved.</footer>
      </div>
    );
  }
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
      {["/admin", "/beyond-sure-admin-portal"].includes(
        location.pathname.replace(/\/$/, ""),
      ) ? (
        <Admin />
      ) : (
        <Candidate />
      )}
      <footer>
        <b>BeyondSure</b>
        <span>Recruitment Assessment</span>
      </footer>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
