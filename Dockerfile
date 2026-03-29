FROM node:20-bullseye-slim 
 
RUN apt-get update && apt-get install -y chromium fonts-liberation libglib2.0-0 libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 --no-install-recommends && rm -rf /var/lib/apt/lists/* 
 
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true 
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium 
 
WORKDIR /app 
COPY package*.json ./ 
RUN npm install 
COPY . . 
 
EXPOSE 7860 
ENV PORT=7860 
 
CMD ["npm", "start"]
