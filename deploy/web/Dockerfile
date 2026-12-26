FROM node:20-alpine AS builder

# Set working directory
WORKDIR /app

# Install pnpm
RUN corepack enable && corepack prepare pnpm@latest --activate

# Copy package files
COPY package.json pnpm-lock.yaml* ./

# Install dependencies
RUN pnpm install --frozen-lockfile

# Copy source code
COPY . .

# Build Next.js
RUN pnpm build

# Production stage
FROM node:20-alpine

WORKDIR /app

# Copy built output from builder
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/package.json ./

# Install only production dependencies
RUN pnpm install --frozen-lockfile --prod

# Expose port
EXPOSE 3000

# Start Next.js in production mode
CMD ["pnpm", "start"]