// Rekognition calls on the working image bytes. Detection only: NO SearchFaces / RecognizeCelebrities / IndexFaces.
import { DetectTextCommand, DetectLabelsCommand, DetectFacesCommand } from '@aws-sdk/client-rekognition';

export async function runRekognition(client, bytes) {
  const Image = { Bytes: bytes };
  const [text, labels, faces] = await Promise.allSettled([
    // WordFilter drops low-confidence OCR words (noise from textures and tiny print) before lines are built.
    client.send(new DetectTextCommand({ Image, Filters: { WordFilter: { MinConfidence: 70 } } })),
    client.send(new DetectLabelsCommand({ Image, MaxLabels: 40, MinConfidence: 55 })),
    client.send(new DetectFacesCommand({ Image, Attributes: ['DEFAULT'] })),
  ]);
  const errors = [text, labels, faces].filter((r) => r.status === 'rejected').map((r) => r.reason?.name || 'Error');
  if (errors.length === 3) {
    const e = new Error('Image analysis service unavailable');
    e.code = 'REKOGNITION_FAILED';
    throw e;
  }
  return {
    textDetections: text.status === 'fulfilled' ? text.value.TextDetections || [] : [],
    labels: labels.status === 'fulfilled' ? labels.value.Labels || [] : [],
    faces: faces.status === 'fulfilled' ? faces.value.FaceDetails || [] : [],
    errors,
  };
}
