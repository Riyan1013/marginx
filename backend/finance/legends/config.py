"""On/off switch for Market Legends (backend).

A code constant, not an environment variable. When False, the /api/v1/legends
routes are not registered and the app behaves exactly as before. The frontend
has its own switch in lib/legends/config.ts.
"""

LEGENDS_ENABLED = True
