# GitHub Support draft — deployment approval absent for queued job

**Repository** [FaridAzis/jogjatrans-service](https://github.com/FaridAzis/jogjatrans-service)  
**Workflow** PM030 internal staging E1 — Stay and Wisata  
**Run** [47146603530](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47146603530)  
**Commit** `9863cf28a6ddea0dcb705fb8847dc6b3e2519c19`  
**First observed** December 3, 2026 UTC  
**Environment** `interop-staging` (ID `29009878740`)  
**Concurrency group** `interop-02-staging`

The unprotected evidence job succeeded. GitHub recorded a review request for the protected job, and the required reviewer received a notification. Opening the run directly or through that notification did not show a **Review deployments** button. Authenticated as the required reviewer, `GET /repos/FaridAzis/jogjatrans-service/actions/runs/47146603530/pending_deployments` returned HTTP 200 with an empty array on both attempts.

| Attempt | Protected job | Result |
| --- | --- | --- |
| 1 | [144396372823](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47146603530/job/144396372823) | Remained queued. Cancelled after the missing request was reproduced. |
| 2 | [144469344346](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47146603530/job/144469344346) | Selective retry of protected job. Remains queued without an available review or runner log. The upstream evidence job is successful. |

The environment requires review from `FaridAzis`. Prevent self-review, wait timer, and admin bypass are disabled. [A previous protected recovery run](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47123794788) completed using the same environment. [An older retry](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47146193656) was shown waiting on the affected run and was cancelled without affecting the queued job.

Please check the server-side deployment protection transition and whether there is a way to restore the review for this run while preserving the required reviewer rule and successful upstream result. No deploy bypass, production deployment, or further retry is requested.
