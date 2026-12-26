import { NextRequest, NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { db } from '@/lib/db';
import { v2 as cloudinary } from 'cloudinary';
import { randomBytes } from 'crypto';
import { Role } from '@prisma/client';
import { IMAGE_RIGHTS_CONFIRMATION_TEXT, extractClientIp } from '@/lib/legal/image-rights';

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME || '',
  api_key: process.env.CLOUDINARY_API_KEY || '',
  api_secret: process.env.CLOUDINARY_API_SECRET || '',
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  logger.log('🚀 Image upload API called');
  
  try {
    logger.log('🔐 Checking authentication...');
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      console.error('[ERROR] Unauthorized - no session');
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    logger.log('[SUCCESS] Session found:', { userId: session.user.id, role: session.user.role });

    // Check if user is admin
    if (session.user.role !== Role.ADMIN) {
      console.error('[ERROR] Not admin:', session.user.role);
      return NextResponse.json({ success: false, error: 'Admin access required' }, { status: 403 });
    }

    logger.log('[SUCCESS] Admin verified');

    // Check if Cloudinary is configured
    const cloudinaryConfigured = !!(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
    logger.log('[INFO] Cloudinary configured:', cloudinaryConfigured);
    
    if (!cloudinaryConfigured && process.env.VSF_SANDBOX !== '1') {
      console.error('[ERROR] Cloudinary environment variables not configured');
      return NextResponse.json({ 
        success: false, 
        error: 'Image upload service not configured. Please contact the administrator.' 
      }, { status: 500 });
    }

    logger.log('📦 Awaiting params...');
    const studioId = (await params).id;
    logger.log('[SUCCESS] Studio ID:', studioId);
    logger.log('[DEBUG] Parsing form data...');
    const formData = await request.formData();
    const file = formData.get('file') as File;
    const alt_text = formData.get('alt_text') as string;

    logger.log('📁 File received:', { 
      hasFile: !!file, 
      fileName: file?.name, 
      fileSize: file?.size,
      fileType: file?.type 
    });

    if (!file) {
      console.error('[ERROR] No file in form data');
      return NextResponse.json({ success: false, error: 'No file uploaded' }, { status: 400 });
    }

    logger.log('[INFO] Looking up studio...');
    const studio = await db.studio_profiles.findUnique({
      where: { id: studioId },
      include: { studio_images: true },
    });

    if (!studio) {
      console.error('[ERROR] Studio not found:', studioId);
      return NextResponse.json({ success: false, error: 'Studio not found' }, { status: 404 });
    }

    logger.log('[SUCCESS] Studio found:', { id: studio.id, imageCount: studio.studio_images.length });

    if (studio.studio_images.length >= 10) {
      console.error('[ERROR] Too many images:', studio.studio_images.length);
      return NextResponse.json({ success: false, error: 'Maximum 10 images allowed per studio' }, { status: 400 });
    }

    logger.log('🔄 Converting file to buffer...');
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    logger.log('[SUCCESS] Buffer created:', buffer.length, 'bytes');

    let imageUrl: string;
    let localImage: Buffer | undefined;
    const imageId = randomBytes(12).toString('hex');
    if (process.env.VSF_SANDBOX === '1') {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || buffer.length > 4000000 ||
        !(buffer.subarray(0, 2).toString('hex') === 'ffd8' || buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ||
          buffer.subarray(8,12).toString() === 'WEBP')) {
        return NextResponse.json({ error: 'Use a JPEG, PNG or WebP under 4 MB.' }, { status: 400 });
      }
      const sharp = (await import('sharp')).default;
      localImage = await sharp(buffer,{limitInputPixels:30000000}).rotate().resize({width:2000,height:960,fit:'inside',withoutEnlargement:true}).webp().toBuffer();
      imageUrl = '/api/review/media/' + imageId;
    } else {
      logger.log('[INFO] Uploading to Cloudinary via direct API...');
      logger.log('[INFO] Cloudinary config being used:', {
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key_length: process.env.CLOUDINARY_API_KEY?.length,
        api_secret_length: process.env.CLOUDINARY_API_SECRET?.length,
      });

      // Use direct API instead of SDK to avoid serverless issues
      const timestamp = Math.round(Date.now() / 1000);
      const folder = `vosf/studios/${studio.id}`;
      const transformation = 'c_limit,h_960,w_2000/f_auto/q_auto';

      // Create signature for authenticated upload
      const crypto = require('crypto');
      const paramsToSign = `folder=${folder}&timestamp=${timestamp}&transformation=${transformation}${process.env.CLOUDINARY_API_SECRET}`;
      const signature = crypto.createHash('sha256').update(paramsToSign).digest('hex');

      // Create form data for Cloudinary API
      const cloudinaryFormData = new FormData();
      cloudinaryFormData.append('file', new Blob([buffer]), file.name);
      cloudinaryFormData.append('timestamp', timestamp.toString());
      cloudinaryFormData.append('folder', folder);
      cloudinaryFormData.append('transformation', transformation);
      cloudinaryFormData.append('api_key', process.env.CLOUDINARY_API_KEY!);
      cloudinaryFormData.append('signature', signature);

      logger.log('📤 Posting to Cloudinary API...');
      const cloudinaryResponse = await fetch(
        `https://api.cloudinary.com/v1_1/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload`,
        {
          method: 'POST',
          body: cloudinaryFormData,
        }
      );

      logger.log('📥 Cloudinary response status:', cloudinaryResponse.status);

      if (!cloudinaryResponse.ok) {
        const errorText = await cloudinaryResponse.text();
        console.error('[ERROR] Cloudinary API error:', errorText);
        throw new Error(`Cloudinary upload failed: ${cloudinaryResponse.status} - ${errorText}`);
      }

      const cloudinaryResult = await cloudinaryResponse.json();
      logger.log('[SUCCESS] Cloudinary upload success:', {
        secure_url: cloudinaryResult.secure_url,
        public_id: cloudinaryResult.public_id
      });

      if (!cloudinaryResult || !cloudinaryResult.secure_url) {
        return NextResponse.json({ success: false, error: 'Failed to upload image to Cloudinary' }, { status: 500 });
      }

      imageUrl = cloudinaryResult.secure_url;
    }

    const imageCount = studio.studio_images.length;
    const clientIp = extractClientIp(request.headers);

    // Create image + persist image-rights confirmation audit record in a single transaction
    const newImage = await db.$transaction(async (tx) => {
      await tx.studio_profiles.update({
        where: { id: studio.id },
        data: {
          image_rights_confirmed_at: new Date(),
          image_rights_confirmed_text: IMAGE_RIGHTS_CONFIRMATION_TEXT,
          image_rights_confirmed_ip: clientIp,
          updated_at: new Date(),
        },
      });

      const saved = await tx.studio_images.create({
        data: {
          id: imageId,
          studio_id: studio.id,
          image_url: imageUrl,
          alt_text: alt_text || '',
          sort_order: imageCount,
        },
      });
      if (localImage) await tx.$executeRaw`INSERT INTO dev3_media (id, data) VALUES (${imageId}, ${localImage})`;
      return saved;
    });

    return NextResponse.json({
      success: true,
      message: 'Image uploaded successfully',
      data: {
        id: newImage.id,
        image_url: newImage.image_url,
        alt_text: newImage.alt_text,
        sort_order: newImage.sort_order,
      },
    }, { status: 201 });
  } catch (error) {
    console.error('[ERROR] Error uploading image:', error);
    
    // Provide more detailed error information for debugging
    let errorMessage = 'Unknown error';
    let errorStack = undefined;
    let cloudinaryError = null;
    
    if (error instanceof Error) {
      errorMessage = error.message;
      errorStack = error.stack;
    } else if (typeof error === 'object' && error !== null) {
      // Cloudinary errors are objects with specific properties
      cloudinaryError = error;
      errorMessage = (error as any).message || (error as any).error?.message || 'Cloudinary upload failed';
    }
    
    const errorDetails = {
      message: errorMessage,
      stack: errorStack,
      errorType: error?.constructor?.name || typeof error,
      cloudinaryError: cloudinaryError,
      cloudinaryConfigured: !!(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET),
      cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME,
      nodeEnv: process.env.NODE_ENV,
    };
    
    console.error('[ERROR] Image upload error details:', JSON.stringify(errorDetails, null, 2));
    
    // Always return details for admin endpoints to help debugging
    return NextResponse.json(
      { 
        success: false, 
        error: errorMessage || 'Failed to upload image',
        details: errorDetails
      },
      { status: 500 }
    );
  }
}

