# Postis dependency audit

The tracked workspace manifests, pnpm workspace configuration, pnpm lockfile, and Dockerfiles contain **zero direct Git or GitHub repository dependencies**. JavaScript packages use the npm registry and workspace links. The Docker build uses an official Node base image, Debian packages, and the locked npm workspace. Its Compose services use PostgreSQL, Redis, Temporal, and Elasticsearch images. Prisma downloads its pinned, checksum-verified engines during client generation. No registry packages or `node_modules` are vendored.

GitHub Actions, documentation links, and optional upstream CLI, skill, and connector instructions are separate from the application dependency graph. The application image builds from this checkout and can also be published to `ghcr.io/planeshiffhter/postis`.

## Optional social and publishing services

The [integration registry](libraries/nestjs-libraries/src/integrations/integration.manager.ts) lists the providers displayed in the application. Each provider is used only when configured or connected.

| Area                                 | Providers                                                                                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Social networks and pages            | X, LinkedIn profiles and pages, Facebook Pages, Threads, Instagram via Facebook and standalone Instagram, Reddit, Pinterest, Dribbble, Tumblr, VK, MeWe |
| Video, streaming, and listings       | YouTube, TikTok and TikTok Business, Twitch, Kick, Google Business Profile                                                                              |
| Federated and decentralized networks | Mastodon, Bluesky, Lemmy, Farcaster via Neynar, Nostr, Moltbook                                                                                         |
| Messaging and communities            | Discord, Slack, Telegram, Whop, Skool via the browser extension                                                                                         |
| Publishing and newsletters           | DEV Community, Hashnode, Medium, WordPress, Listmonk, Beehiiv                                                                                           |

Optional sign-in providers include GitHub, Google, Apple, Farcaster via Neynar, a Solana wallet, and a generic OAuth provider such as Authentik. Optional HubSpot and OpenAI OAuth clients use deployment-specific app credentials. See [the environment example](.env.example) and the provider code for callback URLs and required scopes.

## Optional AI, search, and media services

| Service               | Use                                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| OpenAI                | Copilot and agents, text and image generation, and media workflows (`OPENAI_API_KEY`)                                        |
| Tavily                | Agent web search (`TAVILY_API_KEY`)                                                                                          |
| fal.ai and ElevenLabs | Image-based video generation and speech (`FAL_KEY`, `ELEVENLABS_API_KEY`)                                                    |
| EvoLink               | Seedance video generation (`EVOLINK_API_KEY`)                                                                                |
| HeyGen and ReelFarm   | Avatar video and short-form video generation using integration API keys                                                      |
| RunPod and Deepgram   | Media normalization, video assembly and clipping, and transcription (`RUNPOD_API_KEY` plus endpoint IDs, `DEEPGRAM_API_KEY`) |
| Canva and Polotno     | Optional design and media-editor integrations                                                                                |

Other opt-in services include Cloudflare R2 for uploads, AWS KMS for token encryption, Resend/SES/SMTP for email, Stripe and RevenueCat for billing, Sentry for monitoring, reCAPTCHA, and Dub/Short.io/Kutt/LinkDrip for short links. The application also supports configured analytics or attribution integrations such as Plausible, Google Tag Manager, LeadJourney, and the server-side Meta Conversions API. The bundled browser Meta Pixel and the upstream tracking and support embeds were removed.
