"""Request safety for the public API: who the visitor is, and rate limits.

See ``clientip`` for how the visitor is identified behind Vercel and Render,
and ``limits`` for the limits and why they were chosen. ``install_safety``
adds both to the FastAPI app as one HTTP middleware.
"""

from .limits import install_safety, reset_limits

__all__ = ["install_safety", "reset_limits"]
