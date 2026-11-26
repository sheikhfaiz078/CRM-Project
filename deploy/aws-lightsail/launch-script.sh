#!/bin/bash
# =============================================================================
# GymSales CRM - Lightsail launch script
#
# Paste this whole file into:
#   Lightsail -> Create instance -> "Add launch script"
#
# On the first boot it downloads the CRM from GitHub and runs the full server
# setup (Apache + PHP 8.3 + MySQL 8). It takes about 10-15 minutes.
# Progress: sudo tail -f /var/log/crm-setup.log
# =============================================================================
set -e

mkdir -p /var/www
if [ ! -d /var/www/crm/.git ]; then
  command -v git >/dev/null 2>&1 || { apt-get update -y && apt-get install -y git; }
  git clone --branch main https://github.com/sheikhfaiz078/CRM-Project.git /var/www/crm
fi

bash /var/www/crm/deploy/aws-lightsail/setup-server.sh
