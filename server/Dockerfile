FROM node:20-alpine
RUN apk add --no-cache tesseract-ocr tesseract-ocr-data-por poppler-utils tzdata
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
CMD ["node", "index.js"]
