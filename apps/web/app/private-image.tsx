export function PrivateImage({
  url,
  alt,
  small = false,
}: {
  url?: string;
  alt: string;
  small?: boolean;
}) {
  if (!url) return null;
  return (
    <img
      src={url}
      srcSet={[160, 320, 480, 640]
        .map((width) => url + "&w=" + width + " " + width + "w")
        .join(", ")}
      sizes={small ? "160px" : "(max-width: 650px) 86vw, 530px"}
      width={640}
      height={800}
      decoding="async"
      loading="lazy"
      alt={alt}
    />
  );
}
