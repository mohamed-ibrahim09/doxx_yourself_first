// AWS SDK v3 clients. No explicit credentials: default provider chain -> EC2 instance role (IMDSv2).
import { S3Client } from '@aws-sdk/client-s3';
import { RekognitionClient } from '@aws-sdk/client-rekognition';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { ComprehendClient } from '@aws-sdk/client-comprehend';
import { TextractClient } from '@aws-sdk/client-textract';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

export function createClients(region) {
  const s3 = new S3Client({ region });
  const rekognition = new RekognitionClient({ region });
  const bedrock = new BedrockRuntimeClient({ region });
  const comprehend = new ComprehendClient({ region });
  const textract = new TextractClient({ region });
  const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region }), {
    marshallOptions: { removeUndefinedValues: true, convertEmptyValues: false },
  });
  return { s3, rekognition, bedrock, comprehend, textract, ddb };
}
