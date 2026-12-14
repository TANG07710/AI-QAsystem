from fastapi import FastAPI

from app.db import Base, engine
from app.routers import auth, conversations, job_types, materials, progress, tech_stacks, usage

Base.metadata.create_all(engine)

app = FastAPI(title="鸭鸭学习助手")
app.include_router(auth.router)
app.include_router(job_types.router)
app.include_router(tech_stacks.router)
app.include_router(materials.router)
app.include_router(conversations.router)
app.include_router(progress.router)
app.include_router(usage.router)
