"""ASchenmo Academic — Python sidecar FastAPI entrypoint."""

from __future__ import annotations

import os

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from biodiagram.router import router as biodiagram_router
from documents.router import router as documents_router
from orchestrator.router import router as orchestrator_router
from sciplot.router import router as sciplot_router
from md.router import router as md_router


app = FastAPI(
    title="ASchenmo Academic Backend",
    version="0.2.0",
    description="Workflow orchestrator sidecar for Academic Orchestrator.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(orchestrator_router)
app.include_router(documents_router)
app.include_router(sciplot_router)
app.include_router(biodiagram_router)
app.include_router(md_router)


@app.get("/health")
async def health_check():
    return {"ok": True, "service": "aschenmo-backend", "version": "0.2.0"}


def main() -> None:
    host = os.getenv("ASCHENMO_BACKEND_HOST", "127.0.0.1")
    port = int(os.getenv("ASCHENMO_BACKEND_PORT", "8765"))
    uvicorn.run(app, host=host, port=port)


if __name__ == "__main__":
    main()
