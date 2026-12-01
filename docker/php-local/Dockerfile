# Local test server for the PHP CRM, close to Hostinger shared hosting:
# PHP 8.3 + Apache with mod_rewrite and the extensions install.php checks for.
FROM php:8.3-apache

RUN apt-get update \
 && apt-get install -y --no-install-recommends libpng-dev libjpeg62-turbo-dev libwebp-dev libfreetype6-dev \
      libzip-dev libicu-dev libcurl4-openssl-dev \
 && docker-php-ext-configure gd --with-jpeg --with-webp --with-freetype \
 && docker-php-ext-install -j"$(nproc)" pdo_mysql gd zip intl curl \
 && a2enmod rewrite headers expires \
 && rm -rf /var/lib/apt/lists/*

# Hostinger-like limits.
RUN { echo 'upload_max_filesize=16M'; echo 'post_max_size=20M'; echo 'memory_limit=256M'; \
      echo 'max_execution_time=120'; echo 'date.timezone=Asia/Kolkata'; } > /usr/local/etc/php/conf.d/crm.ini

# The web root is public_html; crm_app sits next to it (one level above the web root).
ENV APACHE_DOCUMENT_ROOT=/var/www/public_html
RUN sed -ri 's!/var/www/html!${APACHE_DOCUMENT_ROOT}!g' /etc/apache2/sites-available/*.conf /etc/apache2/apache2.conf \
 && sed -ri 's!AllowOverride None!AllowOverride All!g' /etc/apache2/apache2.conf
WORKDIR /var/www
