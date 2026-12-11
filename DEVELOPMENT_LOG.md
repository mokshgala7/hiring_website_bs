# Implementation report

## Delivered

The independent Hiring Website project provides a candidate homepage, registration, local device verification, two timed assessment rounds, server-side qualification and manual written review. Recruitment administrators can version assessments, bulk-issue links, replace an invitation with a reason, inspect candidate activity, grade against the rubric and export results. All production resource creation is pending authorization.

The official PNG is copied unchanged. Education Website was read for reference. The Hiring Website has its own package manifest, Python environment, PostgreSQL cluster and schema, private local credentials, AWS stack and documentation. The [file inventory and local startup](README.md), [database setup](DATABASE_SCHEMA.md), [environment and AWS guide](DEPLOYMENT_GUIDE.md), and [actual test results](TESTING.md) cover operational handoff.

## Reference behaviors carried forward

The reference files examined included the Stage 2 Exam and useExam components, Stage 3 and useWritten components, the shared assessment types and word counter, and server-side assessment and written routes. The hiring implementation adapts their interaction patterns to the FastAPI/PostgreSQL backend.

Both rounds have the SAT-style workspace with a draggable, keyboard-adjustable separator, directions, hide/show timer, candidate identity, progress and save status. Stage 2 supports lettered answers, clearing an answer, ABC elimination/restore, Mark for Review, a question-picker dialog with state legend, Back/Next, Check Your Work and explicit final confirmation. The written round uses the same review/navigation controls, a text area, Unicode-aware word counting, autosave and partial submissions. The session activity strip adds the local camera preview and sound, tab and fullscreen counts.

## Assignment-specific differences

| Reference behavior | Hiring implementation |
| --- | --- |
| Selectable 50-question sets, category blueprints and recall locks | Ten supplied MCQs by default, shuffled questions and options with free navigation |
| Multiple progression and ranking modes | Private backend qualification by configured percentage; eight of ten correct under defaults |
| Educational hints, prototype autofill, score reports and model answers | Sensitive evaluation material reserved for staff |
| Three written cases and educational word-count guidance | Five supplied workplace prompts, manual 2/3/3/2 rubric and no length-based score |
| Student enrollment and platform-specific progression | Candidate invitation, single atomic start, mandatory device checks and original-browser resume |
| Institution strip and education branding | BeyondSure official identity and monochrome assessment UI |

## Decisions and remaining acceptance

The initial transition window is three minutes, invitation lifetime seven days and retention 180 days. Assessment settings are versioned and these invitation/transition defaults can be changed in the dashboard. Set retention in the deployment environment. A sample invitation belongs to a fictional local candidate. A real recipient list and production hostname are needed to issue the distribution CSV.

Only explicit Start Assessment consumes an unused invitation. Email previews, opening the page, entering details and media checks leave it available. Candidate privacy text explains monitoring and data use. An administrator can review events without automated disqualification. Browser signals are client-reported. Check physical device behavior and in-app browser permission support on the devices your candidates will use.

The 500-user local campaign passed. The 1,000-user burst had connection resets. No production infrastructure, DNS, billing resources, live Supabase database or candidate emails were created. Validate the actual production quotas, pooled database capacity, billing alerts, privacy terms and staging traffic before distributing links.

