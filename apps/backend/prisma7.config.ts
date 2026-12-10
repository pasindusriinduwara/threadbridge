import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',

  migrations: {
    path: 'prisma/migrations',
  },

  // Use the direct connection for database migrations.
  datasource: {
    url: process.env.DIRECT_URL,
  },
});
