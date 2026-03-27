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
            // /test-runs/new 会被 [runId] 当成 runId=new，改为固定路径 create
            {
                source: '/test-runs/new',
                destination: '/test-runs/create',
                permanent: false,
            },
        ];
    },
};

module.exports = nextConfig;
