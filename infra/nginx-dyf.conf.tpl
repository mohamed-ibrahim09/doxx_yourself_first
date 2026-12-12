# Doxx Yourself First - Nginx origin config (rendered by deploy-on-instance.sh)
# Only CloudFront can reach this box (Security Group = CloudFront origin-facing prefix list).
# Defense in depth: every request must also carry the secret X-Origin-Verify header that
# only our CloudFront distribution adds. The value lives in SSM Parameter Store (SecureString).

limit_req_zone $binary_remote_addr zone=dyf_api:10m rate=20r/s;

server {
    listen 80 default_server;
    server_name _;
    server_tokens off;
    root /var/www/dyf;
    index index.html;

    # API carries JSON only; images go browser -> S3 directly via presigned POST
    client_max_body_size 16k;

    if ($http_x_origin_verify != "__ORIGIN_SECRET__") {
        return 403;
    }

    location /api/ {
        limit_req zone=dyf_api burst=40 nodelay;
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Origin-Verify "";
        proxy_read_timeout 60s;
    }

    location = /config.json {
        add_header Cache-Control "no-store" always;
        try_files $uri =404;
    }

    location = /manifest.webmanifest {
        default_type application/manifest+json;
        add_header Cache-Control "no-cache" always;
        try_files $uri =404;
    }

    location ~ ^/assets/.+\.mjs$ {
        default_type application/javascript;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        try_files $uri =404;
    }

    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        try_files $uri =404;
    }

    location / {
        add_header Cache-Control "no-cache" always;
        try_files $uri $uri/ /index.html;
    }

    # never serve dotfiles
    location ~ /\. { deny all; }
}
