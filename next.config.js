/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    outputFileTracingIncludes: {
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
