"""AI Analyst: plain-language explanations of Studio results, grounded in the engine.

The AI never produces a figure. The server reruns the engine, builds a catalogue
of facts (``facts.py``), and asks a provider (Gemini, falling back to Groq; see
``providers/``) for text that refers to them only by ``{{fact.id}}``
placeholders. ``grounding.py`` rejects any answer containing a digit the model
typed itself or an unknown placeholder, then substitutes the engine's values.
See ``service.py`` for the request flow.
"""
