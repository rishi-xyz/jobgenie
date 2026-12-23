-- Google AI Studio is no longer a key option; OpenRouter and OpenAI are.
--
-- DESTRUCTIVE, on purpose: stored Google keys are deleted. Nothing can use them,
-- and a leftover one would still count as "has their own key". The enum value
-- stays, because old rows in the usage ledger name it.

DELETE FROM "user_provider_key" WHERE "provider" = 'GOOGLE';
