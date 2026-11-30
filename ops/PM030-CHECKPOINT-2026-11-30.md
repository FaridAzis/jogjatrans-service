# PM030 staging checkpoint — 30 November 2026, 20:01 WIB

All results below are scoped to isolated staging, not acceptance or production activation.

- Initial Worker migration and exact candidate deployment: [PASS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46413582799).
- HTTPS readiness/ingress: [10/10 PASS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46415390103).
- Trans -> Stay pairing: [PASS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46416704773).
- Six directional event credentials and Wisata -> Stay pairing: [PASS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46420565903). Four event GET probes to Workers passed. Two to Wisata still need runtime verification.
- Stay/Trans -> Wisata credential creation: [PASS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46423788899). Evidence is in job logs; artifact upload pointed to an incorrect filename and no artifact was saved. Do not rerun this create-only workflow; it must stop on existing credentials.
- Active Wisata candidate e3bbb10, deployment dpl_2DduHdfytTYvh3HNvzUw8RpNQXQ4, readiness HTTP 200, durableStorage=true. All four CI runs passed. New features remain OFF. Trans/Stay active Worker versions after credential installs: 467ef701-2e57-4a26-94f7-94e955aad1b5 / 0a66c07c-67e0-48b1-a854-dfc41c5a80a1. Authenticated runtime probes for newly paired credentials are still outstanding.
- Remaining: Wisata -> Trans credential, Trip operator pairing, refund policy (Trans percent not yet established), safe fixture approval, authenticated final/legacy checker and all acceptance scenarios, scheduler and 24-hour monitoring. Public catalog smoke is not transaction evidence. Do not mark any E1-E6 acceptance cells PASS based on it.
