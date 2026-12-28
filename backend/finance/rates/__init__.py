"""Latest reference exchange rates, with their source and date.

A reference rate is only a suggestion the user may take. No calculation reads
it from here: a rate reaches the engine only as an input the user accepted.

Modules:
    provider  -- one GET to Frankfurter, and every check on its answer
    service   -- RateBook: cache, last good rate, pauses after a failure
    routes    -- GET /api/v1/rates/latest (Studio rate limit, finance/safety)
"""
