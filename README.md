# JobGenie

JobGenie is a modern web application built with Next.js that helps users with job-related tasks and career development. The application features a beautiful UI, AI-powered capabilities, and a robust authentication system.

## Features

- Modern and responsive UI with dark/light mode support
- AI-powered job assistance
- User authentication and authorization
- Interactive job-related tools and features
- PDF generation capabilities
- Real-time data visualization

## Tech Stack

- **Framework**: Next.js 15.2.0
- **Language**: TypeScript
- **UI Components**: 
  - Radix UI
  - Tailwind CSS
  - Lucide React icons
- **Authentication**: NextAuth.js
- **AI Integration**: Google Generative AI
- **Database**: Prisma
- **Form Handling**: React Hook Form with Zod validation
- **PDF Generation**: html2pdf.js, jspdf
- **Data Visualization**: Recharts
- **Markdown Editor**: React MD Editor
- **State Management**: React Hooks
- **Styling**: Tailwind CSS with class-variance-authority

## Prerequisites

- Node.js 18.x or later
- npm or yarn package manager
- Git

## Installation

1. Clone the repository:
```bash
git clone https://github.com/yourusername/jobgenie.git
cd jobgenie
```

2. Install dependencies:
```bash
npm install
# or
yarn install
```

3. Set up environment variables:
Create a `.env` file in the root directory and add the following variables:
```env
# Add your environment variables here
NEXTAUTH_SECRET=your_secret_here
NEXTAUTH_URL=http://localhost:3000
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
GITHUB_CLIENT_ID=your_github_client_id
GITHUB_SECRET=your_github_client_secret
DATABASE_URL=your_databse_url
GEMINI_API_KEY=your_gemini_api_key
```

4. Set up the database:
```bash
npx prisma generate
npx prisma db push
```

## Development

Run the development server:

```bash
npm run dev
# or
yarn dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Building for Production

```bash
npm run build
# or
yarn build
```

To start the production server:

```bash
npm run start
# or
yarn start
```

## Scheduled tasks

Background work that used to happen on the request path — and some that never
happened at all — runs as seven named tasks:

| Task                  | What it does                                                    |
| --------------------- | --------------------------------------------------------------- |
| `jobs:ingest`         | Fetches every job feed outside its minimum interval, then prunes |
| `jobs:prune`          | Drops postings past each source's retention window              |
| `embeddings:backfill` | Embeds and indexes changed documents, 200 at a time             |
| `embeddings:repair`   | Re-embeds chunks left without a vector by a partial failure     |
| `matches:compute`     | Scores every onboarded profile against recent postings          |
| `insights:refresh`    | Regenerates industry insights whose week has elapsed            |
| `digest:build`        | Collects recent, well-read stories per industry in use          |

Run one locally:

```bash
bun run cron jobs:ingest          # or: bun run cron   to list them
```

In a deployment they are HTTP endpoints, guarded by a bearer token:

```bash
curl -X POST "$APP_URL/api/cron/jobs:ingest" -H "Authorization: Bearer $CRON_SECRET"
```

`CRON_SECRET` (`openssl rand -hex 32`) is **required**: with none set the
endpoint answers 503 rather than running unauthenticated, because an open
`/api/cron/jobs:ingest` is a free way for anyone to make the server hammer four
job feeds until their rate limits suspend our access.

Two schedules are committed, and they are not redundant. `vercel.json` is for a
Pro deployment; `.github/workflows/cron.yml` is what actually runs on the free
tier, where Vercel allows two cron jobs evaluated once a day and this project
wants ingestion every three hours. The Actions workflow needs `APP_URL` and
`CRON_SECRET` as repository secrets.

Each task is bounded and idempotent: the schedule is at-least-once, a task
aborts itself at its own budget rather than being cut off mid-write by the
platform, and a failed run answers 500 so a monitor notices instead of showing a
green run that quietly did nothing.

## Project Structure

```
jobgenie/
├── app/                    # Next.js app directory
├── components/            # Reusable UI components
├── lib/                   # Utility functions and configurations
├── prisma/               # Database schema and migrations
├── public/               # Static assets
└── styles/               # Global styles
```

## Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License - see the LICENSE file for details.

## Acknowledgments

- [Next.js](https://nextjs.org/) - The React framework for production
- [Vercel](https://vercel.com/) - The platform for deployment
- All the amazing open-source libraries used in this project
