# Optional model routing

Sentinel answers financial questions from its verified page data. Its default topic router runs in the browser. The optional model router classifies one explicitly submitted question into an allowed topic. It receives the page name and question. Holdings, drafts, conversation history, signing capabilities and fresh market reads stay with the application.

## Local Ollama

On a development machine, install Ollama and download the pinned model once with `ollama pull llama3.2:1b`. The published model is a 1.3 GB Q8_0 download. Local API use requires no API key or hosted inference fee. The machine supplies storage, memory and electricity. [Model details](https://ollama.com/library/llama3.2:1b) · [Local API authentication](https://docs.ollama.com/api/authentication)

Start or restart the local Ollama service with `OLLAMA_NO_CLOUD=1`. Its default address is 127.0.0.1:11434. Set `SENTINEL_LOCAL_INTENT_ROUTER=ollama` on a Sentinel development server bound to localhost. Visit that local web origin, open the assistant and opt into local question matching. Suggested-question buttons continue to use their known topics directly. [Local-only configuration](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features) · [Chat API](https://docs.ollama.com/api/chat)

The application permits one model request at a time per server process, with a six-second timeout, at most 320 question characters, a 1,024-token context and up to 24 output tokens. Unknown topics, model unavailability, contention and timeout fall back to deterministic matching. Installing the Android PWA does not install a model or a Node server on the phone. The public deployment runs the browser router.

## Hosted free tier investigated

Cloudflare Workers Free includes 10,000 Neurons each day. The quota resets at 00:00 UTC. Requests over the Free plan allocation fail. Usage per request varies by model and token counts. For example, the published rates for `@cf/meta/llama-3.2-1b-instruct` are 2,457 Neurons per million input tokens and 18,252 per million output tokens. A hard daily request count cannot be inferred without message sizes. Workers Paid bills overages. Some frontier models require paid access. [Workers AI pricing and quota](https://developers.cloudflare.com/workers-ai/platform/pricing/)

The REST setup requires a Cloudflare account on Workers Free, an Account ID and a Workers AI API token with Read and Edit permissions. Any trial would need a server-held token and explicit handling for quota exhaustion. The released assistant has no Cloudflare adapter and no cloud credentials. [REST setup](https://developers.cloudflare.com/workers-ai/get-started/rest-api/)
