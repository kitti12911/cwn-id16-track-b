# NGINX mock mode (SPEC section 4). The official image renders templates/*.template with envsubst at start
# (${STUDENT_TAG}, ${AI_API_KEY}); nginx's own $variables are left alone because they are not set in the env.
FROM nginx:1.27
COPY templates/ /etc/nginx/templates/
RUN mkdir -p /var/log/hw
