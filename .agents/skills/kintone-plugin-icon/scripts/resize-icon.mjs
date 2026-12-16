import sharp from "sharp";

const input = process.argv[2];

await sharp(input)
  .resize(512, 512, {
    fit: "contain",
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  })
  .png()
  .toFile("public/icon.png");
