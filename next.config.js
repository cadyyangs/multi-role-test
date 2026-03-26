/** @type {import('next').NextConfig} */
const nextConfig = {
    reactStrictMode: true,
    async redirects() {
        return [
            {
                source: '/defect-analysis',
                destination: '/quality-analysis',
                permanent: true,
            },
        ];
    },
};

module.exports = nextConfig;
