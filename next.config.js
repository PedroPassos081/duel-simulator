/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    outputFileTracingIncludes: {
      "/api/duel/rooms/**": [
        "./resources/ocgcore/runtime/*",
        "./node_modules/@n1xx1/ocgcore-wasm/package.json",
        "./node_modules/@n1xx1/ocgcore-wasm/dist/*.js",
        "./node_modules/sql.js/dist/sql-wasm.*",
      ],
      "/*": ["./node_modules/argon2/prebuilds/linux-x64/*.node"],
    },
  },
  images: {
    remotePatterns: [
      // ajuste os domínios reais de onde as imagens de carta virão
      { protocol: "https", hostname: "**" },
    ],
  },
};

module.exports = nextConfig;
