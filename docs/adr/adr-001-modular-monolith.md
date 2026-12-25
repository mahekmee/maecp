# ADR-001: Modular Monolith with Separate Processes

**Status:** Accepted  
**Context:** MAECP must begin with a bounded modular structure but should remain a single deployable unit until measured need justifies splitting.  
**Decision:** Architecture is a modular monolith with separate runtime processes (web, API, worker) sharing a single PostgreSQL database and object storage. Each process imports only its own ports; concrete adapters live in process-specific packages.  
**Consequences:** Simpler deployment, single data transaction, and fewer network failure modes than microservices. Module boundaries are enforced in code; future service split requires an ADR and a measured operational case.
